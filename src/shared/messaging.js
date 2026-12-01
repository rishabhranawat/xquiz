/**
 * Runtime messaging helpers shared by every extension context. Wire format is
 * `{ type: MESSAGE_TYPES.X, ...payload }`; see MESSAGE_TYPES in constants.js.
 */

import { ext } from './browser.js';
import { X_HOSTNAMES } from './constants.js';
import { logger } from './logger.js';

/**
 * True when `url` is an HTTPS URL on X/Twitter.
 * @param {string | undefined} url
 */
export function isXUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && X_HOSTNAMES.includes(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * True when `sender` belongs to this extension (fails closed when sender.id is missing).
 * @param {chrome.runtime.MessageSender | undefined} sender
 */
export function isOwnExtensionSender(sender) {
  const ownId = ext.runtime?.id;
  return Boolean(ownId && sender?.id === ownId);
}

/**
 * True when `sender` is a privileged extension page or background context
 * (not a content script running inside a web tab).
 * @param {chrome.runtime.MessageSender | undefined} sender
 */
export function isExtensionPageSender(sender) {
  if (!isOwnExtensionSender(sender) || sender?.tab != null) return false;
  if (typeof sender.url === 'string' && typeof ext.runtime?.getURL === 'function') {
    const originPrefix = ext.runtime.getURL('');
    if (originPrefix && !sender.url.startsWith(originPrefix)) return false;
  }
  return true;
}

/**
 * True when `sender` is a top-frame content script running on https://x.com or https://twitter.com.
 * @param {chrome.runtime.MessageSender | undefined} sender
 */
export function isXContentSender(sender) {
  if (!isOwnExtensionSender(sender) || sender?.tab?.id == null) return false;
  if (sender.frameId != null && sender.frameId !== 0) return false;
  return isXUrl(sender.url ?? sender.tab?.url);
}

/**
 * False once the extension was reloaded/updated and this context is orphaned.
 * @returns {boolean}
 */
export function isExtensionValid() {
  try {
    return Boolean(ext.runtime?.id);
  } catch {
    return false;
  }
}

/**
 * Sends a message to the extension and resolves with the response. Never
 * rejects: if the context is invalid, nobody is listening or the receiver
 * fails, the fallback is returned instead.
 * @param {string} type A MESSAGE_TYPES value.
 * @param {object} [payload] Extra message fields.
 * @param {any} [fallback] Value to resolve with when no response arrives.
 * @returns {Promise<any>}
 */
export async function sendMessage(type, payload = {}, fallback = null) {
  if (!isExtensionValid()) {
    logger.warn(`Extension context invalidated; dropping ${type}`);
    return fallback;
  }
  try {
    const response = await ext.runtime.sendMessage({ type, ...payload });
    return response ?? fallback;
  } catch (error) {
    // Typically "Receiving end does not exist" (side panel closed, worker restarting).
    logger.debug(`${type} not delivered:`, error.message);
    return fallback;
  }
}

/**
 * Fire-and-forget variant of sendMessage for broadcasts.
 * @param {string} type
 * @param {object} [payload]
 */
export function broadcast(type, payload = {}) {
  return sendMessage(type, payload).then(() => undefined);
}

/**
 * Registers a request/response router (used by the service worker). Every
 * message from this extension gets exactly one response: the handler's
 * return value (sync or async), `{ error: 'INTERNAL_ERROR' }` if it throws, or
 * `{ error: 'UNKNOWN_MESSAGE' }` when no handler exists.
 *
 * Security boundary:
 * - Rejects messages from foreign or unidentified senders (fail-closed).
 * - Enforces privilege separation when `contentTypes` is provided: message
 *   types in `contentTypes` require a top-frame HTTPS X/Twitter content script,
 *   while all other types require a privileged extension page (`!sender.tab`).
 *
 * @param {Record<string, (message: any, sender: chrome.runtime.MessageSender) => any>} handlers
 *   Map of message type -> handler.
 * @param {{beforeHandle?: () => Promise<void>, contentTypes?: Iterable<string>}} [options]
 */
export function registerMessageRouter(handlers, { beforeHandle, contentTypes } = {}) {
  const contentAllowed = contentTypes ? new Set(contentTypes) : null;

  ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!isOwnExtensionSender(sender)) {
      logger.warn('Blocked message from untrusted sender:', sender?.id ?? 'unknown');
      sendResponse({ error: 'UNAUTHORIZED' });
      return false;
    }

    const type = message?.type;
    const handler = Object.hasOwn(handlers, type) ? handlers[type] : null;
    if (!handler) {
      sendResponse({ error: 'UNKNOWN_MESSAGE' });
      return false;
    }

    if (contentAllowed) {
      const authorized = contentAllowed.has(type)
        ? isXContentSender(sender)
        : isExtensionPageSender(sender);
      if (!authorized) {
        logger.warn(`Blocked ${type} from unauthorized context`);
        sendResponse({ error: 'UNAUTHORIZED' });
        return false;
      }
    }

    (async () => {
      await beforeHandle?.();
      return handler(message, sender);
    })()
      .then((response) => sendResponse(response ?? {}))
      .catch((error) => {
        logger.error(`Handler for ${type} failed:`, error);
        sendResponse({ error: 'INTERNAL_ERROR' });
      });
    return true; // keep the channel open for the async response
  });
}

/**
 * Registers a listener that dispatches notifications to handlers without
 * responding (used by the side panel and content script). Unknown types are
 * ignored so other listeners can answer them.
 * @param {Record<string, (message: any, sender: chrome.runtime.MessageSender) => void>} handlers
 */
export function listenForMessages(handlers) {
  ext.runtime.onMessage.addListener((message, sender) => {
    if (!isOwnExtensionSender(sender)) return;
    if (Object.hasOwn(handlers, message?.type)) handlers[message.type](message, sender);
  });
}
