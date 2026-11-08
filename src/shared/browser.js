/**
 * Platform shim: one place that decides which WebExtension namespace to use
 * and which optional APIs exist in the current browser.
 *
 * - Chrome exposes `chrome.*`. Preferring `browser` when present is harmless
 *   (it is promise based) and keeps the unit-test fakes simple.
 * - Resolution is lazy (on every property access) so importing this module
 *   never touches the extension APIs and unit tests can install fakes later.
 * - Optional APIs are feature-detected, never sniffed by user agent, so the
 *   background modules still load in unit tests that install partial fakes.
 */

/** The active extension API namespace, or undefined outside an extension. */
export function getApi() {
  return globalThis.browser ?? globalThis.chrome;
}

/**
 * Lazy proxy for the extension namespace: `ext.storage.local.get(...)`.
 * @type {typeof chrome}
 */
export const ext = new Proxy(/** @type {any} */ ({}), {
  get(_target, property) {
    return getApi()?.[property];
  },
});

const has = (name, method) => typeof getApi()?.[name]?.[method] === 'function';

/** Chrome's side panel. */
export const hasSidePanel = () => has('sidePanel', 'open') && has('sidePanel', 'setOptions');

/** Desktop notifications. */
export const hasNotifications = () => has('notifications', 'create');

/** chrome.alarms. */
export const hasAlarms = () => has('alarms', 'create') && has('alarms', 'get');
