/**
 * XQuiz side panel (entry point).
 *
 * Creates each view and connects them to the background through messages.
 * To add a view: create `<name>-view.js` exporting `create<Name>View()`,
 * add its markup to index.html and instantiate it in `init()`.
 */

import { MESSAGE_TYPES } from '../shared/constants.js';
import { hasSidePanel, isTouchPrimary } from '../shared/browser.js';
import {
  isExtensionPageSender,
  isXContentSender,
  listenForMessages,
  sendMessage,
} from '../shared/messaging.js';
import { AI_PROVIDERS, AI_STATES } from '../shared/on-device-ai.js';
import { createEmptyStats } from '../shared/stats.js';
import { byId, setHidden } from './dom.js';
import { createHistoryView } from './history-view.js';
import { createQuizView } from './quiz-view.js';
import { createSettingsView } from './settings-view.js';
import { createShareView } from './share-view.js';
import { createStatsView } from './stats-view.js';

/** No side panel (Safari): this page is the toolbar popup, so use the popup layout. */
function applyLayout() {
  const root = document.documentElement;
  root.classList.toggle('layout-popup', !hasSidePanel());
  root.classList.toggle('touch', isTouchPrimary());
}

async function init() {
  applyLayout();
  const statsView = createStatsView();
  const historyView = createHistoryView();

  const aiBanner = byId('ai-banner');
  const aiBannerText = byId('ai-banner-text');
  const aiBannerDownload = byId('ai-banner-download');
  const openSettingsInline = byId('open-settings-inline');

  let quizEnabled = true;
  let lastAiStatus = null;

  function renderAiBanner(status) {
    lastAiStatus = status;
    const shouldShow = Boolean(quizEnabled && status && status.state !== AI_STATES.AVAILABLE);
    setHidden(aiBanner, !shouldShow);
    if (!shouldShow) return;

    aiBannerText.textContent = status.reason;
    const canDownload =
      status.provider === AI_PROVIDERS.CHROME && status.state === AI_STATES.DOWNLOADABLE;
    setHidden(aiBannerDownload, !canDownload);
    aiBannerDownload.disabled = false;
    aiBannerDownload.textContent = 'Download on-device model';
  }

  function applyQuizMode(enabled) {
    quizEnabled = Boolean(enabled);
    quizView.setQuizEnabled(quizEnabled);
    renderAiBanner(lastAiStatus);
  }

  const quizView = createQuizView({
    async onAnswer(isCorrect) {
      const response = await sendMessage(MESSAGE_TYPES.SUBMIT_ANSWER, { isCorrect });
      if (response?.stats) statsView.render(response.stats);
    },
    async onNext() {
      if (!quizEnabled) {
        quizView.setQuizEnabled(false);
        return;
      }
      const response = await sendMessage(MESSAGE_TYPES.REQUEST_QUIZ, {}, { quiz: null });
      quizView.setGenerating(Boolean(response.generating));
      if (response.quiz) {
        quizView.show(response.quiz);
        await historyView.load();
      } else {
        quizView.showIdle();
      }
    },
  });

  const settingsView = createSettingsView({
    onSaved: (settings) => {
      quizView.setTweetsPerQuiz(settings.tweetsPerQuiz);
      applyQuizMode(settings.quizEnabled);
      if (settings.quizEnabled && !quizView.hasActiveQuiz()) fetchAndDisplayQuiz();
    },
    onStatsReset: (stats) => statsView.render(stats),
    onAiStatus: renderAiBanner,
  });

  createShareView();

  /** Pulls the next queued quiz (if any) into the panel. */
  async function fetchAndDisplayQuiz() {
    if (!quizEnabled) {
      quizView.setQuizEnabled(false);
      return;
    }
    const response = await sendMessage(MESSAGE_TYPES.REQUEST_QUIZ, {}, { quiz: null });
    quizView.setGenerating(Boolean(response.generating));
    if (response.quiz) {
      quizView.show(response.quiz);
      await historyView.load();
    } else if (response.message) {
      quizView.showMessage(response.message, 'Keep scrolling');
    }
  }

  openSettingsInline.addEventListener('click', () => settingsView.open());
  aiBannerDownload.addEventListener('click', () => settingsView.downloadModel(aiBannerDownload));

  listenForMessages({
    [MESSAGE_TYPES.QUIZ_GENERATING]: ({ generating }, sender) => {
      if (!quizEnabled || !isExtensionPageSender(sender)) return;
      quizView.setGenerating(Boolean(generating));
    },
    [MESSAGE_TYPES.QUIZ_READY]: (_message, sender) => {
      if (!quizEnabled || !isExtensionPageSender(sender)) return;
      quizView.showNotification();
      quizView.updateProgress(0, quizView.getTweetsPerQuiz());
      if (!quizView.hasActiveQuiz()) fetchAndDisplayQuiz();
    },
    [MESSAGE_TYPES.TWEET_PROGRESS]: ({ current, total }, sender) => {
      if (!quizEnabled || !isXContentSender(sender)) return;
      quizView.updateProgress(current, total);
    },
    [MESSAGE_TYPES.QUIZ_ERROR]: ({ message }, sender) => {
      if (!quizEnabled || !isExtensionPageSender(sender)) return;
      quizView.setGenerating(false);
      settingsView.refreshAiStatus();
      quizView.showMessage(message || 'Unable to generate quiz on device.');
    },
  });

  const settings = await settingsView.load();
  quizView.setTweetsPerQuiz(settings.tweetsPerQuiz);
  applyQuizMode(settings.quizEnabled);

  const statsResponse = await sendMessage(MESSAGE_TYPES.GET_STATS, {}, null);
  statsView.render(statsResponse?.stats ?? createEmptyStats());

  await historyView.load();
  await settingsView.refreshAiStatus();
  if (settings.quizEnabled) await fetchAndDisplayQuiz();
}

init();
