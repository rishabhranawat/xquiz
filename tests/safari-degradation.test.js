// Safari has no side panel API: the background modules must load and run
// without it, and quiz generation bridges through native messaging.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

const load = (path) => import(`${path}?safari=${Math.random()}`);

let local;
let listeners;

beforeEach(() => {
  local = {};
  listeners = [];
  const area = (store) => ({
    get: async (keys) => {
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, store[k]]));
    },
    set: async (items) => Object.assign(store, structuredClone(items)),
    remove: async (keys) => [].concat(keys).forEach((k) => delete store[k]),
  });
  const event = { addListener: (fn) => listeners.push(fn) };
  // Deliberately no sidePanel, notifications or alarms.
  globalThis.browser = {
    runtime: {
      id: 'self',
      onInstalled: event,
      onStartup: event,
      onMessage: event,
      sendMessage: async () => undefined,
      sendNativeMessage: async (_appId, payload) => {
        if (payload.type === 'AI_AVAILABILITY') return { state: 'available' };
        return {
          text: JSON.stringify({
            type: 'true_false',
            question: 'Safari native quiz?',
            options: ['True', 'False'],
            answer: 'true',
            explanation: 'Generated on device.',
          }),
        };
      },
    },
    storage: { local: area(local), sync: area({}), onChanged: event },
    tabs: { onUpdated: event, onActivated: event },
    action: { onClicked: event },
  };
});

afterEach(() => {
  delete globalThis.browser;
});

test('registerSidePanel does nothing without a side panel', async () => {
  const { registerSidePanel } = await load('../src/background/side-panel.js');
  registerSidePanel();
  assert.equal(listeners.length, 0);
});

test('OPEN_SIDE_PANEL reports unsupported instead of throwing', async () => {
  const { messageHandlers } = await load('../src/background/side-panel.js');
  const response = await messageHandlers.OPEN_SIDE_PANEL({}, { tab: { id: 1 } });
  assert.equal(response.success, false);
  assert.equal(response.unsupported, true);
});

test('Safari generates quizzes on-device through native messaging', async () => {
  const { generateQuiz } = await load('../src/background/quiz-generator.js');
  const result = await generateQuiz(
    [{ id: '1', contentHash: 'h1', author: 'a', text: 'A Safari tweet worth quizzing' }],
    { quizType: 'true_false' }
  );
  assert.equal(result.quiz.question, 'Safari native quiz?');
});
