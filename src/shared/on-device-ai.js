/**
 * On-device AI client for quiz generation.
 *
 * Uses built-in browser/OS models so no tweet text ever leaves the device:
 * - Chrome (desktop): Chrome Built-in AI Prompt API (`LanguageModel` / Gemini Nano)
 * - Safari (iOS/iPadOS/macOS): Apple Foundation Models via native messaging to
 *   the Swift Safari Web Extension handler
 */

import { ext, hasNativeMessaging } from './browser.js';

export const AI_PROVIDERS = Object.freeze({
  CHROME: 'chrome',
  APPLE: 'apple',
  NONE: 'none',
});

export const AI_STATES = Object.freeze({
  AVAILABLE: 'available',
  DOWNLOADABLE: 'downloadable',
  DOWNLOADING: 'downloading',
  UNAVAILABLE: 'unavailable',
});

export const NATIVE_AI_ACTIONS = Object.freeze({
  AVAILABILITY: 'AI_AVAILABILITY',
  GENERATE: 'AI_GENERATE',
});

/** Safari routes sendNativeMessage to the containing app regardless of this id. */
export const SAFARI_NATIVE_APP_ID = 'application.id';

const PROVIDER_LABELS = Object.freeze({
  [AI_PROVIDERS.CHROME]: 'Chrome Built-in AI (Gemini Nano)',
  [AI_PROVIDERS.APPLE]: 'Apple Intelligence (On-Device)',
  [AI_PROVIDERS.NONE]: 'On-device AI',
});

const CHROME_MODEL_OPTIONS = Object.freeze({
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
});

const DEFAULT_TOP_K = 3;

export class OnDeviceAiError extends Error {
  /**
   * @param {string} state One of AI_STATES.
   * @param {string} provider One of AI_PROVIDERS.
   * @param {string} message User-facing error message.
   */
  constructor(state, provider, message) {
    super(message);
    this.name = 'OnDeviceAiError';
    this.state = state;
    this.provider = provider;
  }
}

/**
 * Returns Chrome's Built-in AI `LanguageModel` namespace when supported.
 * @param {typeof globalThis} [scope]
 */
export function getChromeLanguageModel(scope = globalThis) {
  const lm = scope?.LanguageModel;
  if (lm && typeof lm.availability === 'function' && typeof lm.create === 'function') {
    return lm;
  }
  return null;
}

/**
 * Detects which on-device AI runtime is present in this browser.
 * @param {typeof globalThis} [scope]
 */
export function getActiveAiProvider(scope = globalThis) {
  if (getChromeLanguageModel(scope)) return AI_PROVIDERS.CHROME;
  if (hasNativeMessaging()) return AI_PROVIDERS.APPLE;
  return AI_PROVIDERS.NONE;
}

/** Normalizes both current and legacy Chrome availability strings. */
export function normalizeAvailabilityState(raw) {
  if (raw === AI_STATES.AVAILABLE || raw === 'readily') return AI_STATES.AVAILABLE;
  if (raw === AI_STATES.DOWNLOADABLE || raw === 'after-download') return AI_STATES.DOWNLOADABLE;
  if (raw === AI_STATES.DOWNLOADING) return AI_STATES.DOWNLOADING;
  return AI_STATES.UNAVAILABLE;
}

async function queryChromeAvailability(lm) {
  try {
    return normalizeAvailabilityState(await lm.availability(CHROME_MODEL_OPTIONS));
  } catch {
    return normalizeAvailabilityState(await lm.availability());
  }
}

function defaultReason(provider, state) {
  if (state === AI_STATES.AVAILABLE) return '';
  if (provider === AI_PROVIDERS.CHROME) {
    if (state === AI_STATES.DOWNLOADABLE) {
      return 'Download Chrome’s on-device model once to generate quizzes privately.';
    }
    if (state === AI_STATES.DOWNLOADING) {
      return 'Chrome is downloading the on-device AI model. Quizzes will work once it finishes.';
    }
    return 'Chrome Built-in AI is unavailable on this device. Check hardware requirements or Chrome flags.';
  }
  if (provider === AI_PROVIDERS.APPLE) {
    if (state === AI_STATES.DOWNLOADING) {
      return 'Apple Intelligence is still preparing its on-device model. Try again shortly.';
    }
    return 'Apple Intelligence is unavailable. Requires iOS/macOS 26+ with Apple Intelligence enabled.';
  }
  return 'On-device AI is not available in this browser. Use Chrome (Built-in AI) or Safari (Apple Intelligence).';
}

/**
 * Inspects on-device AI availability without triggering a model download.
 * @param {typeof globalThis} [scope]
 * @returns {Promise<{provider: string, state: string, label: string, reason: string}>}
 */
export async function getOnDeviceAiStatus(scope = globalThis) {
  const provider = getActiveAiProvider(scope);
  const label = PROVIDER_LABELS[provider];

  if (provider === AI_PROVIDERS.CHROME) {
    const lm = getChromeLanguageModel(scope);
    try {
      const state = await queryChromeAvailability(lm);
      return { provider, state, label, reason: defaultReason(provider, state) };
    } catch (error) {
      return {
        provider,
        state: AI_STATES.UNAVAILABLE,
        label,
        reason: error?.message || defaultReason(provider, AI_STATES.UNAVAILABLE),
      };
    }
  }

  if (provider === AI_PROVIDERS.APPLE) {
    try {
      const response = await ext.runtime.sendNativeMessage(SAFARI_NATIVE_APP_ID, {
        type: NATIVE_AI_ACTIONS.AVAILABILITY,
      });
      const state = normalizeAvailabilityState(response?.state);
      return {
        provider,
        state,
        label,
        reason:
          typeof response?.reason === 'string' && response.reason
            ? response.reason
            : defaultReason(provider, state),
      };
    } catch {
      return {
        provider,
        state: AI_STATES.UNAVAILABLE,
        label,
        reason: defaultReason(provider, AI_STATES.UNAVAILABLE),
      };
    }
  }

  return {
    provider,
    state: AI_STATES.UNAVAILABLE,
    label,
    reason: defaultReason(provider, AI_STATES.UNAVAILABLE),
  };
}

/**
 * Triggers a one-time download of Chrome's on-device model. Must be called
 * directly from a user gesture (e.g. a button click in the side panel).
 * @param {{onProgress?: (fraction: number) => void, scope?: typeof globalThis}} [options]
 */
export async function prepareOnDeviceAi({ onProgress, scope = globalThis } = {}) {
  const lm = getChromeLanguageModel(scope);
  if (!lm) return getOnDeviceAiStatus(scope);

  const state = await queryChromeAvailability(lm);
  if (state === AI_STATES.AVAILABLE || state === AI_STATES.UNAVAILABLE) {
    return {
      provider: AI_PROVIDERS.CHROME,
      state,
      label: PROVIDER_LABELS[AI_PROVIDERS.CHROME],
      reason: defaultReason(AI_PROVIDERS.CHROME, state),
    };
  }

  let session;
  try {
    session = await lm.create({
      ...CHROME_MODEL_OPTIONS,
      monitor(monitor) {
        monitor?.addEventListener?.('downloadprogress', (event) => {
          const loaded = Number(event?.loaded);
          if (Number.isFinite(loaded)) onProgress?.(Math.min(Math.max(loaded, 0), 1));
        });
      },
    });
  } finally {
    session?.destroy?.();
  }

  return getOnDeviceAiStatus(scope);
}

/**
 * Runs a prompt on the device's built-in language model and returns raw text.
 * Never makes a network request.
 * @param {string} prompt
 * @param {object} [options]
 * @param {string} [options.systemPrompt]
 * @param {object} [options.responseConstraint] JSON Schema for Chrome structured output.
 * @param {number} [options.temperature]
 * @param {number} [options.topK]
 * @param {'quiz' | 'text'} [options.task] Native bridge task hint for Apple Foundation Models.
 * @param {string} [options.quizType] Quiz type hint for Apple Foundation Models guided generation.
 * @param {typeof globalThis} [options.scope]
 * @returns {Promise<string>}
 */
export async function requestOnDeviceText(
  prompt,
  {
    systemPrompt,
    responseConstraint,
    temperature,
    topK,
    task = 'text',
    quizType,
    scope = globalThis,
  } = {}
) {
  const provider = getActiveAiProvider(scope);

  if (provider === AI_PROVIDERS.CHROME) {
    const lm = getChromeLanguageModel(scope);
    const state = await queryChromeAvailability(lm);
    if (state !== AI_STATES.AVAILABLE) {
      throw new OnDeviceAiError(state, provider, defaultReason(provider, state));
    }

    /** @type {Record<string, any>} */
    const createOptions = { ...CHROME_MODEL_OPTIONS };
    if (systemPrompt) {
      createOptions.initialPrompts = [{ role: 'system', content: systemPrompt }];
    }
    if (typeof temperature === 'number') {
      createOptions.temperature = temperature;
      createOptions.topK = typeof topK === 'number' ? topK : DEFAULT_TOP_K;
    }

    let session;
    try {
      session = await lm.create(createOptions);
      const promptOptions = responseConstraint ? { responseConstraint } : undefined;
      const text = promptOptions
        ? await session.prompt(prompt, promptOptions)
        : await session.prompt(prompt);
      if (typeof text !== 'string' || !text.trim()) {
        throw new OnDeviceAiError(
          AI_STATES.UNAVAILABLE,
          provider,
          'No content returned from on-device AI.'
        );
      }
      return text;
    } finally {
      session?.destroy?.();
    }
  }

  if (provider === AI_PROVIDERS.APPLE) {
    let response;
    try {
      response = await ext.runtime.sendNativeMessage(SAFARI_NATIVE_APP_ID, {
        type: NATIVE_AI_ACTIONS.GENERATE,
        task,
        quizType: quizType ?? null,
        systemPrompt: systemPrompt ?? '',
        prompt,
        temperature: typeof temperature === 'number' ? temperature : null,
      });
    } catch (error) {
      throw new OnDeviceAiError(
        AI_STATES.UNAVAILABLE,
        provider,
        error?.message || defaultReason(provider, AI_STATES.UNAVAILABLE)
      );
    }

    if (response?.error) {
      throw new OnDeviceAiError(
        normalizeAvailabilityState(response.state ?? AI_STATES.UNAVAILABLE),
        provider,
        String(response.error)
      );
    }
    if (typeof response?.text !== 'string' || !response.text.trim()) {
      throw new OnDeviceAiError(
        AI_STATES.UNAVAILABLE,
        provider,
        'No content returned from on-device AI.'
      );
    }
    return response.text;
  }

  throw new OnDeviceAiError(
    AI_STATES.UNAVAILABLE,
    AI_PROVIDERS.NONE,
    defaultReason(AI_PROVIDERS.NONE, AI_STATES.UNAVAILABLE)
  );
}
