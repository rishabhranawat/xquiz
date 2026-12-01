// Exercises the service worker modules against an in-memory fake of the
// chrome.* APIs and on-device AI: persistence across "worker restarts",
// message routing, quiz generation and Quiz mode toggling.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { dateKey } from '../src/shared/daily-log.js';

let storage;
let syncStorage;
let messageListener;
let broadcasts;

function installFakeChrome() {
  storage = {};
  syncStorage = {};
  messageListener = null;
  broadcasts = [];
  const read = (store) => async (keys) => {
    const list = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, store[k]]));
  };
  globalThis.chrome = {
    runtime: {
      id: 'self',
      onMessage: { addListener: (fn) => (messageListener = fn) },
      sendMessage: async (msg) => {
        broadcasts.push(msg);
        return undefined;
      },
    },
    storage: {
      local: {
        get: read(storage),
        set: async (items) => Object.assign(storage, structuredClone(items)),
        remove: async (keys) => [].concat(keys).forEach((k) => delete storage[k]),
      },
      sync: {
        get: read(syncStorage),
        set: async (items) => Object.assign(syncStorage, structuredClone(items)),
        remove: async (keys) => [].concat(keys).forEach((k) => delete syncStorage[k]),
      },
    },
  };
}

function mockChromeAi(responseText, { availability = 'available' } = {}) {
  const calls = [];
  globalThis.LanguageModel = {
    availability: async () => availability,
    create: async (createOptions) => ({
      prompt: async (prompt, promptOptions) => {
        calls.push({ createOptions, prompt, promptOptions });
        return typeof responseText === 'function' ? responseText(prompt) : responseText;
      },
      destroy: () => {},
    }),
  };
  return calls;
}

/** Fresh module instances simulate a restarted service worker. */
const load = (path) => import(`${path}?restart=${Math.random()}`);

beforeEach(installFakeChrome);
afterEach(() => {
  delete globalThis.LanguageModel;
  delete globalThis.browser;
  delete globalThis.fetch;
});

test('quiz queue survives a service worker restart', async () => {
  const first = await load('../src/background/quiz-queue.js');
  await first.enqueueQuiz({ question: 'one' });
  await first.enqueueQuiz({ question: 'two' });

  const second = await load('../src/background/quiz-queue.js'); // new worker, empty memory
  assert.equal((await second.dequeueQuiz()).question, 'one');
  assert.equal((await second.dequeueQuiz()).question, 'two');
  assert.equal(await second.dequeueQuiz(), null);
});

test('stats persist and concurrent submissions do not race', async () => {
  const first = await load('../src/background/stats.js');
  await Promise.all([
    first.submitAnswer(true),
    first.submitAnswer(true),
    first.submitAnswer(false),
  ]);

  const second = await load('../src/background/stats.js');
  assert.deepEqual(await second.getStats(), {
    totalQuestions: 3,
    correctAnswers: 2,
    currentStreak: 0,
    bestStreak: 2,
  });
  assert.equal((await second.resetStats()).totalQuestions, 0);
});

test('daily answer log persists, rides along GET_STATS, and legacy stats still load', async () => {
  storage.stats = { totalQuestions: 10, correctAnswers: 7, currentStreak: 1, bestStreak: 4 };
  const first = await load('../src/background/stats.js');
  const day = new Date();
  await first.submitAnswer(true, day);
  await first.submitAnswer(false, day);

  const second = await load('../src/background/stats.js'); // restarted worker
  const response = await second.messageHandlers.GET_STATS();
  assert.equal(response.stats.totalQuestions, 12);
  assert.deepEqual(response.dailyLog, { [dateKey(day)]: { answered: 2, correct: 1 } });

  await second.resetStats();
  assert.deepEqual(await second.getDailyLog(), {});
});

test('message router always responds, including unknown types and failures', async () => {
  const { registerMessageRouter } = await load('../src/shared/messaging.js');
  registerMessageRouter({
    PING: () => ({ pong: true }),
    VOID: async () => undefined,
    BOOM: () => {
      throw new Error('boom');
    },
  });

  const call = (message, sender = { id: 'self' }) =>
    new Promise((resolve) => {
      const keepOpen = messageListener(message, sender, resolve);
      if (!keepOpen) return; // responded synchronously
    });

  assert.deepEqual(await call({ type: 'PING' }), { pong: true });
  assert.deepEqual(await call({ type: 'VOID' }), {});
  assert.deepEqual(await call({ type: 'BOOM' }), { error: 'INTERNAL_ERROR' });
  assert.deepEqual(await call({ type: 'NOPE' }), { error: 'UNKNOWN_MESSAGE' });
  assert.deepEqual(await call({ type: 'toString' }), { error: 'UNKNOWN_MESSAGE' });
  assert.deepEqual(await call({}), { error: 'UNKNOWN_MESSAGE' });
  assert.deepEqual(await call({ type: 'PING' }, { id: 'other' }), { error: 'UNAUTHORIZED' });
  assert.deepEqual(await call({ type: 'PING' }, {}), { error: 'UNAUTHORIZED' });
  assert.deepEqual(await call({ type: 'PING' }, null), { error: 'UNAUTHORIZED' });
});

test('TWEETS_COLLECTED fails gracefully without claiming tweets when on-device AI is unavailable', async () => {
  const { messageHandlers } = await load('../src/background/quiz-generator.js');
  const tweets = [{ id: '1', contentHash: 'h', author: 'a', text: 'hello world, this is a tweet' }];

  const result = await messageHandlers.TWEETS_COLLECTED({ tweets });
  assert.equal(result.success, false);
  assert.equal(result.aiState, 'unavailable');
  assert.match(result.error, /On-device AI/);
  assert.equal(storage.usedTweetHashes, undefined, 'tweets stay unused while AI is unavailable');

  const invalid = await messageHandlers.TWEETS_COLLECTED({ tweets: 'nope' });
  assert.equal(invalid.success, false);
});

test('TWEETS_COLLECTED is a quiet no-op when Quiz mode is disabled', async () => {
  syncStorage.quizEnabled = false;
  const calls = mockChromeAi(
    JSON.stringify({ type: 'true_false', question: 'Q?', answer: 'true' })
  );
  const { messageHandlers } = await load('../src/background/quiz-generator.js');
  const tweets = [{ id: '1', contentHash: 'h', author: 'a', text: 'hello world, this is a tweet' }];

  const result = await messageHandlers.TWEETS_COLLECTED({ tweets });
  assert.deepEqual(result, { success: false, disabled: true });
  assert.equal(calls.length, 0);
  assert.equal(broadcasts.length, 0, 'must not broadcast QUIZ_ERROR when quiz mode is off');
  assert.equal(
    storage.usedTweetHashes,
    undefined,
    'must not consume tweets while quiz mode is off'
  );
});

test('generateQuiz runs on-device with Chrome Built-in AI and never calls fetch', async () => {
  globalThis.fetch = async () => assert.fail('must not make network requests');
  const quiz = {
    type: 'true_false',
    question: 'Q?',
    options: ['True', 'False'],
    answer: 'true',
    explanation: 'From tweet.',
  };
  const calls = mockChromeAi(JSON.stringify(quiz));
  const { generateQuiz } = await load('../src/background/quiz-generator.js');

  const result = await generateQuiz(
    [{ id: '1', contentHash: 'h', author: 'a', text: 'some tweet text' }],
    { quizType: 'true_false' }
  );
  assert.equal(result.quiz.question, 'Q?');
  assert.equal(result.quiz.tweetCount, 1);
  assert.equal('tweets' in result.quiz, false, 'raw tweet contents are never persisted');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].promptOptions.responseConstraint.properties.type.enum, ['true_false']);

  // The same tweet is not quizzed twice.
  const again = await generateQuiz([
    { id: '1', contentHash: 'h', author: 'a', text: 'some tweet text' },
  ]);
  assert.match(again.error, /already been used|have been used/);
});

test('GET_AI_STATUS reports on-device AI availability', async () => {
  mockChromeAi('', { availability: 'downloadable' });
  const { messageHandlers } = await load('../src/background/quiz-generator.js');
  const status = await messageHandlers.GET_AI_STATUS();
  assert.equal(status.provider, 'chrome');
  assert.equal(status.state, 'downloadable');
});

test('quiz generation broadcasts QUIZ_GENERATING and exposes generating state to REQUEST_QUIZ', async () => {
  let resolvePrompt;
  const promptStarted = new Promise((resolve) => {
    globalThis.LanguageModel = {
      availability: async () => 'available',
      create: async () => ({
        prompt: () => {
          resolve();
          return new Promise((done) => {
            resolvePrompt = done;
          });
        },
        destroy: () => {},
      }),
    };
  });

  const { generateQuiz } = await import('../src/background/quiz-generator.js');
  const { messageHandlers: queueHandlers } = await import('../src/background/quiz-queue.js');

  const pending = generateQuiz(
    [{ id: '99', contentHash: 'h99', author: 'a', text: 'a tweet waiting on inference' }],
    { quizType: 'true_false' }
  );
  await promptStarted;

  assert.deepEqual(broadcasts, [{ type: 'QUIZ_GENERATING', generating: true }]);
  const midFlight = await queueHandlers.REQUEST_QUIZ();
  assert.equal(midFlight.quiz, null);
  assert.equal(midFlight.generating, true);

  resolvePrompt(
    JSON.stringify({
      type: 'true_false',
      question: 'Was it generated?',
      options: ['True', 'False'],
      answer: 'true',
      explanation: 'Yes.',
    })
  );
  const result = await pending;
  assert.equal(result.quiz.question, 'Was it generated?');
  assert.deepEqual(broadcasts, [
    { type: 'QUIZ_GENERATING', generating: true },
    { type: 'QUIZ_GENERATING', generating: false },
  ]);
  const after = await queueHandlers.REQUEST_QUIZ();
  assert.equal(after.generating, false);
});
