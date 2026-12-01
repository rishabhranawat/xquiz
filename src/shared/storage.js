/**
 * Promise-based wrappers over chrome.storage and the settings persistence
 * layout. All settings are non-secret preferences stored in storage.sync
 * (Safari maps sync onto local storage). Safe to import anywhere; chrome is
 * only touched when a function is called.
 */

import { ext } from './browser.js';
import {
  LEGACY_LOCAL_SETTING_KEYS,
  LEGACY_SYNC_SETTING_KEYS,
  SYNC_SETTING_KEYS,
} from './constants.js';
import { migrateLegacySettings, normalizeSettings } from './settings.js';

/** Current plus legacy keys; legacy values are migrated by normalizeSettings. */
const READ_SYNC_KEYS = [...SYNC_SETTING_KEYS, ...LEGACY_SYNC_SETTING_KEYS];

/**
 * @param {string | string[]} keys
 * @returns {Promise<Record<string, any>>}
 */
export const getLocal = (keys) => ext.storage.local.get(keys);

/** @param {Record<string, any>} items */
export const setLocal = (items) => ext.storage.local.set(items);

/**
 * Reads all synced settings, normalized.
 * @returns {Promise<ReturnType<typeof normalizeSettings>>}
 */
export async function loadSyncedSettings() {
  const synced = await ext.storage.sync.get(READ_SYNC_KEYS);
  return normalizeSettings(synced);
}

/**
 * Reads all settings, normalized.
 * @returns {Promise<ReturnType<typeof normalizeSettings>>}
 */
export function loadSettings() {
  return loadSyncedSettings();
}

/**
 * Normalizes and persists settings; returns what was stored.
 * Also clears any legacy keys (including old local API keys).
 * @param {Partial<ReturnType<typeof normalizeSettings>>} raw
 */
export async function saveSettings(raw) {
  const normalized = normalizeSettings(raw);
  await ext.storage.sync.set(normalized);
  await ext.storage.sync.remove?.(LEGACY_SYNC_SETTING_KEYS);
  await ext.storage.local.remove?.(LEGACY_LOCAL_SETTING_KEYS);
  return normalized;
}

/**
 * Safari maps storage.sync onto storage.local, so a change to a synced key may
 * be reported under either area. Synced and local key names never overlap.
 * @param {string} area
 */
export const isSettingsArea = (area) => area === 'sync' || area === 'local';

/**
 * Calls `callback` with the normalized synced settings whenever any of them
 * change (in any extension context).
 * @param {(settings: ReturnType<typeof normalizeSettings>) => void} callback
 */
export function onSyncedSettingsChanged(callback) {
  ext.storage.onChanged.addListener((changes, area) => {
    if (!isSettingsArea(area) || !SYNC_SETTING_KEYS.some((key) => key in changes)) return;
    loadSyncedSettings().then(callback);
  });
}

/**
 * One-off storage upgrade: rewrites legacy synced settings into their current
 * shape and deletes legacy synced and local keys (including old API keys).
 * Safe to call repeatedly (a no-op once migrated).
 */
export async function migrateStoredSettings() {
  const stored = await ext.storage.sync.get(LEGACY_SYNC_SETTING_KEYS);
  if (LEGACY_SYNC_SETTING_KEYS.some((key) => key in stored)) {
    const current = await ext.storage.sync.get(SYNC_SETTING_KEYS);
    const { distractionMode, hideVideos, hideImageOnly } = migrateLegacySettings({
      ...current,
      ...stored,
    });
    await ext.storage.sync.set(
      Object.fromEntries(
        Object.entries({ distractionMode, hideVideos, hideImageOnly }).filter(
          ([, value]) => value !== undefined
        )
      )
    );
    await ext.storage.sync.remove?.(LEGACY_SYNC_SETTING_KEYS);
  }

  await ext.storage.local.remove?.(LEGACY_LOCAL_SETTING_KEYS);
}
