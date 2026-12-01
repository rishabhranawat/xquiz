// Tests for the on-device AI abstraction: Chrome Built-in AI (LanguageModel)
// and Safari native messaging (Apple Foundation Models).

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  AI_PROVIDERS,
  AI_STATES,
  NATIVE_AI_ACTIONS,
  OnDeviceAiError,
  getActiveAiProvider,
  getOnDeviceAiStatus,
  normalizeAvailabilityState,
  prepareOnDeviceAi,
  requestOnDeviceText,
} from '../src/shared/on-device-ai.js';

afterEach(() => {
  delete globalThis.LanguageModel;
  delete globalThis.browser;
  delete globalThis.chrome;
});

test('normalizeAvailabilityState maps current and legacy status strings', () => {
  assert.equal(normalizeAvailabilityState('available'), AI_STATES.AVAILABLE);
  assert.equal(normalizeAvailabilityState('readily'), AI_STATES.AVAILABLE);
  assert.equal(normalizeAvailabilityState('downloadable'), AI_STATES.DOWNLOADABLE);
  assert.equal(normalizeAvailabilityState('after-download'), AI_STATES.DOWNLOADABLE);
  assert.equal(normalizeAvailabilityState('downloading'), AI_STATES.DOWNLOADING);
  assert.equal(normalizeAvailabilityState('unavailable'), AI_STATES.UNAVAILABLE);
  assert.equal(normalizeAvailabilityState('no'), AI_STATES.UNAVAILABLE);
  assert.equal(normalizeAvailabilityState(undefined), AI_STATES.UNAVAILABLE);
});

test('getActiveAiProvider detects Chrome, Safari native messaging, or none', () => {
  assert.equal(getActiveAiProvider(), AI_PROVIDERS.NONE);

  globalThis.browser = { runtime: { sendNativeMessage: async () => ({}) } };
  assert.equal(getActiveAiProvider(), AI_PROVIDERS.APPLE);

  globalThis.LanguageModel = { availability: async () => 'available', create: async () => ({}) };
  assert.equal(getActiveAiProvider(), AI_PROVIDERS.CHROME);
});

test('Chrome status reports availability and falls back when options argument throws', async () => {
  let callCount = 0;
  globalThis.LanguageModel = {
    availability: async (options) => {
      callCount++;
      if (options) throw new TypeError('unsupported options');
      return 'after-download';
    },
    create: async () => ({}),
  };

  const status = await getOnDeviceAiStatus();
  assert.equal(callCount, 2);
  assert.equal(status.provider, AI_PROVIDERS.CHROME);
  assert.equal(status.state, AI_STATES.DOWNLOADABLE);
  assert.match(status.reason, /Download Chrome/);
});

test('Chrome prepareOnDeviceAi tracks download progress and destroys the probe session', async () => {
  let state = 'downloadable';
  let destroyed = false;
  const progress = [];

  globalThis.LanguageModel = {
    availability: async () => state,
    create: async ({ monitor }) => {
      const listeners = [];
      monitor({
        addEventListener: (name, fn) => name === 'downloadprogress' && listeners.push(fn),
      });
      listeners.forEach((fn) => fn({ loaded: 0.25 }));
      listeners.forEach((fn) => fn({ loaded: 1.2 })); // clamped to 1
      state = 'available';
      return {
        destroy: () => {
          destroyed = true;
        },
      };
    },
  };

  const status = await prepareOnDeviceAi({ onProgress: (v) => progress.push(v) });
  assert.deepEqual(progress, [0.25, 1]);
  assert.equal(destroyed, true);
  assert.equal(status.state, AI_STATES.AVAILABLE);
});

test('Chrome requestOnDeviceText passes system prompt, sampling params, schema and cleans up', async () => {
  let createArgs;
  let promptArgs;
  let destroyed = false;
  const schema = { type: 'object', properties: { ok: { type: 'boolean' } } };

  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async (opts) => {
      createArgs = opts;
      return {
        prompt: async (text, opts2) => {
          promptArgs = { text, opts2 };
          return '{"ok":true}';
        },
        destroy: () => {
          destroyed = true;
        },
      };
    },
  };

  const output = await requestOnDeviceText('hello', {
    systemPrompt: 'be brief',
    responseConstraint: schema,
    temperature: 0.5,
  });

  assert.equal(output, '{"ok":true}');
  assert.deepEqual(createArgs.initialPrompts, [{ role: 'system', content: 'be brief' }]);
  assert.equal(createArgs.temperature, 0.5);
  assert.equal(createArgs.topK, 3);
  assert.equal(promptArgs.text, 'hello');
  assert.deepEqual(promptArgs.opts2, { responseConstraint: schema });
  assert.equal(destroyed, true);
});

test('Chrome requestOnDeviceText refuses without calling create() when not available', async () => {
  let created = false;
  globalThis.LanguageModel = {
    availability: async () => 'downloadable',
    create: async () => {
      created = true;
      return {};
    },
  };

  await assert.rejects(
    () => requestOnDeviceText('hello'),
    (error) =>
      error instanceof OnDeviceAiError &&
      error.state === AI_STATES.DOWNLOADABLE &&
      error.provider === AI_PROVIDERS.CHROME
  );
  assert.equal(created, false);
});

test('Safari native messaging checks availability and generates text on device', async () => {
  const calls = [];
  globalThis.browser = {
    runtime: {
      sendNativeMessage: async (appId, payload) => {
        calls.push({ appId, payload });
        if (payload.type === NATIVE_AI_ACTIONS.AVAILABILITY) {
          return { state: 'available' };
        }
        return { text: '{"type":"true_false","question":"Q","answer":"true"}' };
      },
    },
  };

  const status = await getOnDeviceAiStatus();
  assert.equal(status.provider, AI_PROVIDERS.APPLE);
  assert.equal(status.state, AI_STATES.AVAILABLE);

  const text = await requestOnDeviceText('tweets', {
    systemPrompt: 'sys',
    task: 'quiz',
    quizType: 'true_false',
    temperature: 0.7,
  });
  assert.match(text, /"true_false"/);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].payload.task, 'quiz');
  assert.equal(calls[1].payload.quizType, 'true_false');
});

test('Safari native messaging surfaces unavailable state and native errors cleanly', async () => {
  globalThis.browser = {
    runtime: {
      sendNativeMessage: async (_appId, payload) => {
        if (payload.type === NATIVE_AI_ACTIONS.AVAILABILITY) {
          return { state: 'unavailable', reason: 'Turn on Apple Intelligence.' };
        }
        return { state: 'unavailable', error: 'Apple Intelligence is off.' };
      },
    },
  };

  const status = await getOnDeviceAiStatus();
  assert.equal(status.state, AI_STATES.UNAVAILABLE);
  assert.equal(status.reason, 'Turn on Apple Intelligence.');

  await assert.rejects(
    () => requestOnDeviceText('hi'),
    (error) =>
      error instanceof OnDeviceAiError &&
      error.provider === AI_PROVIDERS.APPLE &&
      error.message === 'Apple Intelligence is off.'
  );
});

test('no built-in AI runtime reports unavailable and rejects cleanly', async () => {
  const status = await getOnDeviceAiStatus();
  assert.equal(status.provider, AI_PROVIDERS.NONE);
  assert.equal(status.state, AI_STATES.UNAVAILABLE);

  await assert.rejects(
    () => requestOnDeviceText('hi'),
    (error) => error instanceof OnDeviceAiError && error.provider === AI_PROVIDERS.NONE
  );
});
