/**
 * Settings modal: loading, editing and saving user settings, on-device AI
 * status/download controls, plus the "reset stats" / "clear tweet history"
 * maintenance actions.
 */

import { MESSAGE_TYPES, PAGE_IDS } from '../shared/constants.js';
import { sendMessage } from '../shared/messaging.js';
import {
  AI_PROVIDERS,
  AI_STATES,
  getActiveAiProvider,
  getOnDeviceAiStatus,
  normalizeAvailabilityState,
  prepareOnDeviceAi,
} from '../shared/on-device-ai.js';
import { normalizeSettings } from '../shared/settings.js';
import { byId, setHidden } from './dom.js';

const AI_STATE_BADGES = Object.freeze({
  [AI_STATES.AVAILABLE]: 'Ready',
  [AI_STATES.DOWNLOADABLE]: 'Download needed',
  [AI_STATES.DOWNLOADING]: 'Downloading…',
  [AI_STATES.UNAVAILABLE]: 'Unavailable',
});

/**
 * Queries on-device AI status. Chrome's LanguageModel API is called directly;
 * Safari queries the background script (which bridges via native messaging).
 */
export async function fetchAiStatus() {
  if (getActiveAiProvider() === AI_PROVIDERS.CHROME) {
    return getOnDeviceAiStatus();
  }
  const response = await sendMessage(MESSAGE_TYPES.GET_AI_STATUS, {}, null);
  if (response && typeof response.state === 'string') return response;
  return getOnDeviceAiStatus();
}

/**
 * @param {object} callbacks
 * @param {(settings: object) => void} callbacks.onSaved Called after settings were saved.
 * @param {(stats: object) => void} callbacks.onStatsReset Called with the zeroed stats.
 * @param {(status: object) => void} [callbacks.onAiStatus] Called whenever AI status updates.
 */
export function createSettingsView({ onSaved, onStatsReset, onAiStatus }) {
  const el = {
    modal: byId('settings-modal'),
    openButton: byId('settings-btn'),
    closeButton: byId('close-settings'),
    saveButton: byId('save-settings'),
    aiProviderLabel: byId('ai-provider-label'),
    aiStatusBadge: byId('ai-status-badge'),
    aiStatusHint: byId('ai-status-hint'),
    downloadAiButton: byId('download-ai-btn'),
    quizMode: byId('quiz-mode-toggle'),
    quizOptions: byId('quiz-options'),
    tweetsSlider: byId('tweets-per-quiz'),
    tweetsValue: byId('tweets-value'),
    viewTimeSlider: byId('view-time-seconds'),
    viewTimeValue: byId('view-time-value'),
    distractionMode: byId('distraction-mode-toggle'),
    distractionOptions: byId('distraction-options'),
    hideVideos: byId('hide-videos-toggle'),
    hideImageOnly: byId('hide-image-only-toggle'),
    resetStats: byId('reset-stats'),
    clearTweetHistory: byId('clear-history'),
  };
  const pageCheckboxes = [...document.querySelectorAll('[data-track-page]')];

  const syncQuizOptions = () => setHidden(el.quizOptions, !el.quizMode.checked);

  /** The sub-options only make sense (and show) while Distraction mode is on. */
  const syncDistractionOptions = () =>
    setHidden(el.distractionOptions, !el.distractionMode.checked);

  function renderAiStatus(status) {
    const safeState = normalizeAvailabilityState(status?.state);
    el.aiProviderLabel.textContent = status?.label || 'On-device AI';
    el.aiStatusBadge.textContent = Object.hasOwn(AI_STATE_BADGES, safeState)
      ? AI_STATE_BADGES[safeState]
      : 'Unavailable';
    el.aiStatusBadge.className = `ai-status-badge ${safeState}`;
    el.aiStatusHint.textContent =
      safeState === AI_STATES.AVAILABLE
        ? 'All quiz generation runs locally on your device. No API key or cloud requests.'
        : status?.reason || 'On-device AI is unavailable.';
    const canDownload =
      status?.provider === AI_PROVIDERS.CHROME && safeState === AI_STATES.DOWNLOADABLE;
    setHidden(el.downloadAiButton, !canDownload);
    el.downloadAiButton.disabled = false;
    el.downloadAiButton.textContent = 'Download on-device model';
    onAiStatus?.({ ...status, state: safeState });
  }

  async function refreshAiStatus() {
    const status = await fetchAiStatus();
    renderAiStatus(status);
    return status;
  }

  async function downloadModel(button = el.downloadAiButton) {
    button.disabled = true;
    button.textContent = 'Downloading model…';
    el.downloadAiButton.disabled = true;
    el.aiStatusBadge.textContent = AI_STATE_BADGES[AI_STATES.DOWNLOADING];
    el.aiStatusBadge.className = `ai-status-badge ${AI_STATES.DOWNLOADING}`;

    try {
      const status = await prepareOnDeviceAi({
        onProgress(fraction) {
          const percent = Math.round(fraction * 100);
          const label = `Downloading model… ${percent}%`;
          button.textContent = label;
          el.downloadAiButton.textContent = label;
        },
      });
      renderAiStatus(status);
      return status;
    } catch (error) {
      el.aiStatusHint.textContent = error?.message || 'Could not download on-device model.';
      button.disabled = false;
      el.downloadAiButton.disabled = false;
      button.textContent = 'Retry download';
      el.downloadAiButton.textContent = 'Retry download';
      return null;
    }
  }

  const open = () => {
    setHidden(el.modal, false);
    refreshAiStatus();
  };
  const close = () => setHidden(el.modal, true);

  /** Writes settings into the form controls. */
  function populate(settings) {
    el.quizMode.checked = settings.quizEnabled;
    syncQuizOptions();
    el.tweetsSlider.value = settings.tweetsPerQuiz;
    el.tweetsValue.textContent = settings.tweetsPerQuiz;
    const seconds = settings.viewTimeMs / 1000;
    el.viewTimeSlider.value = seconds;
    el.viewTimeValue.textContent = `${seconds}s`;
    el.distractionMode.checked = settings.distractionMode;
    el.hideVideos.checked = settings.hideVideos;
    el.hideImageOnly.checked = settings.hideImageOnly;
    syncDistractionOptions();
    pageCheckboxes.forEach((checkbox) => {
      checkbox.checked = settings.allowedPages.includes(checkbox.value);
    });
  }

  /** Reads the form controls into a normalized settings object. */
  function readForm() {
    let allowedPages = pageCheckboxes.filter((cb) => cb.checked).map((cb) => cb.value);
    if (allowedPages.length === 0) {
      // At least one page must be tracked; fall back to the home timeline.
      allowedPages = [PAGE_IDS.HOME];
      pageCheckboxes.forEach((cb) => {
        if (cb.value === PAGE_IDS.HOME) cb.checked = true;
      });
    }
    return normalizeSettings({
      quizEnabled: el.quizMode.checked,
      tweetsPerQuiz: parseInt(el.tweetsSlider.value, 10),
      viewTimeMs: parseInt(el.viewTimeSlider.value, 10) * 1000,
      distractionMode: el.distractionMode.checked,
      hideVideos: el.hideVideos.checked,
      hideImageOnly: el.hideImageOnly.checked,
      allowedPages,
    });
  }

  async function save() {
    const settings = readForm();
    await sendMessage(MESSAGE_TYPES.UPDATE_SETTINGS, settings);
    close();
    onSaved(settings);
  }

  async function resetStats() {
    if (!confirm('Reset all stats? This cannot be undone.')) return;
    const response = await sendMessage(MESSAGE_TYPES.RESET_STATS);
    if (response?.stats) onStatsReset(response.stats);
    close();
  }

  async function clearTweetHistory() {
    const warning =
      "Clear tweet history? You may see quizzes about tweets you've already been tested on.";
    if (!confirm(warning)) return;
    await sendMessage(MESSAGE_TYPES.CLEAR_TWEET_HISTORY);
    close();
  }

  el.openButton.addEventListener('click', open);
  el.closeButton.addEventListener('click', close);
  el.modal.addEventListener('click', (event) => {
    if (event.target === el.modal) close();
  });
  el.quizMode.addEventListener('change', syncQuizOptions);
  el.tweetsSlider.addEventListener('input', () => {
    el.tweetsValue.textContent = el.tweetsSlider.value;
  });
  el.viewTimeSlider.addEventListener('input', () => {
    el.viewTimeValue.textContent = `${el.viewTimeSlider.value}s`;
  });
  el.distractionMode.addEventListener('change', syncDistractionOptions);
  el.downloadAiButton.addEventListener('click', () => downloadModel(el.downloadAiButton));
  el.saveButton.addEventListener('click', save);
  el.resetStats.addEventListener('click', resetStats);
  el.clearTweetHistory.addEventListener('click', clearTweetHistory);

  return {
    /** Fetches settings from the background and fills the form. Returns them. */
    async load() {
      const settings = normalizeSettings(await sendMessage(MESSAGE_TYPES.GET_SETTINGS, {}, {}));
      populate(settings);
      return settings;
    },
    open,
    refreshAiStatus,
    downloadModel,
  };
}
