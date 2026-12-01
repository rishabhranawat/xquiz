// Full integration tests wiring the real background service-worker message
// router end-to-end against an in-memory extension runtime and on-device AI,
// including content-script vs. extension-page privilege separation.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { MESSAGE_TYPES } from '../src/shared/constants.js';

let localStore;
let syncStore;
let messageListener;
let broadcasts;

const EXTENSION_SENDER = {
  id: 'xquiz-ext-id',
  url: 'chrome-extension://xquiz-ext-id/sidepanel/index.html',
};

const CONTENT_SENDER = {
  id: 'xquiz-ext-id',
  tab: { id: 1, url: 'https://x.com/home' },
  frameId: 0,
  url: 'https://x.com/home',
};

function installRuntime() {
  localStore = {};
  syncStore = {};
  messageListener = null;
  broadcasts = [];

  const area = (store) => ({
    get: async (keys) => {
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, store[k]]));
    },
    set: async (items) => Object.assign(store, structuredClone(items)),
    remove: async (keys) => [].concat(keys).forEach((k) => delete store[k]),
  });

  const noopEvent = { addListener: () => {} };

  globalThis.chrome = {
    runtime: {
      id: 'xquiz-ext-id',
      getURL: (p) => `chrome-extension://xquiz-ext-id/${p}`,
      onInstalled: noopEvent,
      onMessage: { addListener: (fn) => (messageListener = fn) },
      sendMessage: async (msg) => {
        broadcasts.push(msg);
        return undefined;
      },
    },
    storage: {
      local: area(localStore),
      sync: area(syncStore),
      onChanged: noopEvent,
    },
    sidePanel: {
      open: async () => undefined,
      setOptions: async () => undefined,
    },
    action: { onClicked: noopEvent },
    tabs: {
      get: async (id) => ({ id, url: 'https://x.com/home' }),
      sendMessage: async () => undefined,
      onUpdated: noopEvent,
      onActivated: noopEvent,
    },
  };
}

function send(type, payload = {}, sender = EXTENSION_SENDER) {
  return new Promise((resolve) => {
    const keepOpen = messageListener({ type, ...payload }, sender, resolve);
    if (!keepOpen) return;
  });
}

function mockOnDeviceModel(quizFactory) {
  let count = 0;
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async () => JSON.stringify(quizFactory(++count)),
      destroy: () => {},
    }),
  };
}

const loadFreshServiceWorker = () =>
  import(`../src/background/service-worker.js?integration=${Math.random()}`);

beforeEach(installRuntime);
afterEach(() => {
  delete globalThis.LanguageModel;
  delete globalThis.chrome;
  delete globalThis.fetch;
});

test('end-to-end quiz lifecycle: collect -> generate -> dequeue -> answer -> stats -> history', async () => {
  globalThis.fetch = async () => assert.fail('must never make network requests');
  mockOnDeviceModel((n) => ({
    type: 'multiple_choice',
    question: `Question #${n} about tweets?`,
    options: ['a) Alpha', 'b) Beta', 'c) Gamma', 'd) Delta'],
    answer: 'b',
    explanation: 'Tweet 1 mentioned Beta.',
  }));

  await loadFreshServiceWorker();

  const aiStatus = await send(MESSAGE_TYPES.GET_AI_STATUS);
  assert.equal(aiStatus.provider, 'chrome');
  assert.equal(aiStatus.state, 'available');

  const tweets = [
    { id: '10', contentHash: 'hash-10', author: 'dev', text: 'Beta shipped today with 2x speed.' },
    { id: '11', contentHash: 'hash-11', author: 'ops', text: 'All systems nominal on Tuesday.' },
  ];

  const collected = await send(MESSAGE_TYPES.TWEETS_COLLECTED, { tweets }, CONTENT_SENDER);
  assert.deepEqual(collected, { success: true });
  assert.deepEqual(broadcasts, [
    { type: MESSAGE_TYPES.QUIZ_GENERATING, generating: true },
    { type: MESSAGE_TYPES.QUIZ_READY },
    { type: MESSAGE_TYPES.QUIZ_GENERATING, generating: false },
  ]);

  const { quiz, generating } = await send(MESSAGE_TYPES.REQUEST_QUIZ);
  assert.equal(generating, false);
  assert.equal(quiz.question, 'Question #1 about tweets?');
  assert.equal(quiz.tweetCount, 2);
  assert.equal('tweets' in quiz, false);

  // Dequeueing records it in quiz history.
  const { history } = await send(MESSAGE_TYPES.GET_QUIZ_HISTORY);
  assert.equal(history.length, 1);
  assert.equal(history[0].question, 'Question #1 about tweets?');

  // Submitting answers updates stats and daily answer log.
  const s1 = await send(MESSAGE_TYPES.SUBMIT_ANSWER, { isCorrect: true });
  assert.equal(s1.stats.correctAnswers, 1);
  assert.equal(s1.stats.currentStreak, 1);

  const s2 = await send(MESSAGE_TYPES.SUBMIT_ANSWER, { isCorrect: false });
  assert.equal(s2.stats.totalQuestions, 2);
  assert.equal(s2.stats.currentStreak, 0);
  assert.equal(s2.stats.bestStreak, 1);

  // Maintenance actions clear persisted state cleanly.
  await send(MESSAGE_TYPES.CLEAR_QUIZ_HISTORY);
  assert.deepEqual((await send(MESSAGE_TYPES.GET_QUIZ_HISTORY)).history, []);

  await send(MESSAGE_TYPES.RESET_STATS);
  assert.equal((await send(MESSAGE_TYPES.GET_STATS)).stats.totalQuestions, 0);
});

test('end-to-end Quiz mode toggle pauses generation and preserves tweets until re-enabled', async () => {
  mockOnDeviceModel(() => ({
    type: 'true_false',
    question: 'Did it wait?',
    options: ['True', 'False'],
    answer: 'true',
    explanation: 'Yes.',
  }));

  await loadFreshServiceWorker();

  await send(MESSAGE_TYPES.UPDATE_SETTINGS, { quizEnabled: false, tweetsPerQuiz: 4 });
  const saved = await send(MESSAGE_TYPES.GET_SETTINGS);
  assert.equal(saved.quizEnabled, false);
  assert.equal(saved.tweetsPerQuiz, 4);

  const tweets = [
    { id: '20', contentHash: 'hash-20', author: 'alice', text: 'A tweet read while quiz is off.' },
  ];
  const skipped = await send(MESSAGE_TYPES.TWEETS_COLLECTED, { tweets }, CONTENT_SENDER);
  assert.deepEqual(skipped, { success: false, disabled: true });
  assert.equal(broadcasts.length, 0);

  // Turning Quiz mode back on allows the same tweets to be quizzed.
  await send(MESSAGE_TYPES.UPDATE_SETTINGS, { quizEnabled: true, tweetsPerQuiz: 4 });
  const generated = await send(MESSAGE_TYPES.TWEETS_COLLECTED, { tweets }, CONTENT_SENDER);
  assert.deepEqual(generated, { success: true });
  const { quiz } = await send(MESSAGE_TYPES.REQUEST_QUIZ);
  assert.equal(quiz.question, 'Did it wait?');

  // Clearing tweet history allows re-quizzing the same content.
  await send(MESSAGE_TYPES.CLEAR_TWEET_HISTORY);
  const again = await send(MESSAGE_TYPES.TWEETS_COLLECTED, { tweets }, CONTENT_SENDER);
  assert.deepEqual(again, { success: true });
});

test('enforces privilege boundaries: blocks foreign senders, content scripts on privileged endpoints, and non-HTTPS/subframe senders', async () => {
  await loadFreshServiceWorker();

  // Foreign or missing sender.id blocked everywhere.
  for (const badSender of [{ id: 'evil-extension-id' }, {}, null]) {
    assert.deepEqual(await send(MESSAGE_TYPES.GET_SETTINGS, {}, badSender), {
      error: 'UNAUTHORIZED',
    });
  }

  // Content script on x.com CANNOT call privileged extension-page endpoints.
  for (const privileged of [
    MESSAGE_TYPES.GET_SETTINGS,
    MESSAGE_TYPES.UPDATE_SETTINGS,
    MESSAGE_TYPES.GET_STATS,
    MESSAGE_TYPES.RESET_STATS,
    MESSAGE_TYPES.SUBMIT_ANSWER,
    MESSAGE_TYPES.REQUEST_QUIZ,
    MESSAGE_TYPES.GET_QUIZ_HISTORY,
    MESSAGE_TYPES.CLEAR_QUIZ_HISTORY,
    MESSAGE_TYPES.CLEAR_TWEET_HISTORY,
    MESSAGE_TYPES.GET_AI_STATUS,
  ]) {
    assert.deepEqual(await send(privileged, {}, CONTENT_SENDER), { error: 'UNAUTHORIZED' });
  }

  // Subframe or cleartext HTTP senders CANNOT call content-script endpoints.
  const subframeSender = { ...CONTENT_SENDER, frameId: 2 };
  const httpSender = {
    ...CONTENT_SENDER,
    url: 'http://x.com/home',
    tab: { id: 1, url: 'http://x.com/home' },
  };
  const otherSiteSender = {
    ...CONTENT_SENDER,
    url: 'https://evil.example/home',
    tab: { id: 1, url: 'https://evil.example/home' },
  };
  for (const untrustedContent of [subframeSender, httpSender, otherSiteSender, EXTENSION_SENDER]) {
    assert.deepEqual(await send(MESSAGE_TYPES.TWEETS_COLLECTED, { tweets: [] }, untrustedContent), {
      error: 'UNAUTHORIZED',
    });
  }
});
