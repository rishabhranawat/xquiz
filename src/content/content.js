/**
 * XQuiz content script (entry point, runs on x.com / twitter.com).
 *
 * Wires together the content modules: watches the feed for tweets, counts the
 * ones the user actually reads (attention-tracker), batches them
 * (tweet-collector) and hands each full batch to the background for quiz
 * generation. To add a feature, create a module and initialise it in `init()`.
 */

import { MESSAGE_TYPES } from '../shared/constants.js';
import { logger } from '../shared/logger.js';
import {
  isExtensionPageSender,
  isExtensionValid,
  listenForMessages,
  sendMessage,
} from '../shared/messaging.js';
import { normalizeSettings } from '../shared/settings.js';
import { loadSyncedSettings, onSyncedSettingsChanged } from '../shared/storage.js';
import { createAttentionTracker } from './attention-tracker.js';
import { createAutoOpen } from './auto-open.js';
import { createDistractionFilter, isPostHidden } from './distraction.js';
import { isOnTrackedPage, watchNavigation } from './page-tracker.js';
import {
  createStatusIndicator,
  ensureStatusIndicator,
  removeStatusIndicator,
  updateStatusIndicator,
} from './status-indicator.js';
import { createTweetCollector } from './tweet-collector.js';
import {
  extractTweetData,
  findTweetElements,
  isQuizWorthyText,
  readTweetFingerprint,
} from './tweet-extractor.js';

const MUTATION_SCAN_DELAY_MS = 300;
const SCROLL_SCAN_DELAY_MS = 500;
const INITIAL_SCAN_DELAY_MS = 1000;
// Hiding must beat the user's eye, so it uses a much shorter debounce.
const DISTRACTION_SCAN_DELAY_MS = 50;

/** Latest user settings (kept fresh via chrome.storage.onChanged). */
let settings = null;
/** Whether the current page is one the user chose to track. */
let isActive = false;
/** Number of tweet batches currently waiting on on-device quiz generation. */
let pendingGenerations = 0;
/** Cleanup handle returned by watchNavigation(). */
let stopNavigation = null;

const collector = createTweetCollector();
const distraction = createDistractionFilter({ onCountChange: () => refreshStatus() });
const autoOpen = createAutoOpen();
const attention = createAttentionTracker({
  isActive: () => isActive,
  getRequiredViewMs: () => settings.viewTimeMs,
  onTweetRead: handleTweetRead,
});

function debounce(fn, delayMs) {
  let timeoutId;
  return () => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(fn, delayMs);
  };
}

function statusState() {
  return {
    active: isActive,
    quizEnabled: settings.quizEnabled,
    generating: pendingGenerations > 0,
    count: collector.size,
    total: settings.tweetsPerQuiz,
    hidden: settings.distractionMode ? distraction.hiddenCount : 0,
  };
}

function shouldShowStatusIndicator() {
  return Boolean(settings && (settings.quizEnabled || settings.distractionMode));
}

function syncStatusIndicator() {
  if (!settings || !isExtensionValid()) return;
  if (!shouldShowStatusIndicator()) {
    removeStatusIndicator();
    return;
  }
  ensureStatusIndicator(statusState());
  updateStatusIndicator(statusState());
}

function refreshStatus() {
  syncStatusIndicator();
}

function sendProgress() {
  if (!isExtensionValid()) return;
  syncStatusIndicator();
  if (!settings.quizEnabled) return;
  sendMessage(MESSAGE_TYPES.TWEET_PROGRESS, {
    current: collector.size,
    total: settings.tweetsPerQuiz,
  });
}

async function flushTweets() {
  if (!settings.quizEnabled || collector.size === 0 || !isExtensionValid()) return;
  const tweets = collector.drain();
  pendingGenerations++;
  logger.debug(`Sending ${tweets.length} tweets for quiz generation`);
  sendProgress(); // show generating indicator instead of flashing 0/N
  try {
    await sendMessage(MESSAGE_TYPES.TWEETS_COLLECTED, { tweets });
  } finally {
    pendingGenerations = Math.max(0, pendingGenerations - 1);
    syncStatusIndicator();
  }
}

function handleTweetRead(tweetElement) {
  if (!settings.quizEnabled) return;
  const tweet = extractTweetData(tweetElement);
  if (
    isPostHidden(tweetElement) ||
    !tweet ||
    !isQuizWorthyText(tweet.text) ||
    !collector.add(tweet)
  )
    return;

  logger.debug(`Read tweet ${collector.size}/${settings.tweetsPerQuiz} from @${tweet.author}`);
  sendProgress();
  if (collector.size >= settings.tweetsPerQuiz) flushTweets();
}

/** Re-evaluates whether the current page is tracked and updates the badge. */
function refreshActiveState() {
  const active =
    settings.quizEnabled && isOnTrackedPage(window.location.pathname, settings.allowedPages);
  if (active === isActive) return;
  isActive = active;
  syncStatusIndicator();
  logger.debug(isActive ? 'Tracking active' : 'Tracking paused');
  if (!isActive) attention.cancelAll();
}

/** Attaches hover tracking to any new, trackable tweets in the feed. */
function scanForTweets() {
  if (!isExtensionValid()) {
    logger.debug('Extension context invalidated, stopping');
    domObserver.disconnect();
    stopNavigation?.();
    stopNavigation = null;
    removeStatusIndicator();
    return;
  }

  distraction.scan();
  refreshActiveState();
  syncStatusIndicator();
  if (!isActive) return;

  for (const tweetElement of findTweetElements()) {
    if (attention.isObserving(tweetElement)) continue;
    if (isPostHidden(tweetElement)) continue; // Distraction mode: never quiz on hidden posts

    const tweet = readTweetFingerprint(tweetElement);
    if (!tweet || !isQuizWorthyText(tweet.text) || collector.hasSeen(tweet.contentHash)) continue;

    attention.observe(tweetElement);
  }
}

const scheduleMutationScan = debounce(scanForTweets, MUTATION_SCAN_DELAY_MS);
const scheduleScrollScan = debounce(scanForTweets, SCROLL_SCAN_DELAY_MS);

const scheduleDistractionScan = debounce(() => distraction.scan(), DISTRACTION_SCAN_DELAY_MS);

const domObserver = new MutationObserver((mutations) => {
  if (!mutations.some((mutation) => mutation.addedNodes.length > 0)) return;
  scheduleDistractionScan();
  scheduleMutationScan();
});

function applySettings(newSettings) {
  settings = newSettings;
  distraction.apply(settings);
  autoOpen.setAllowed(settings.quizEnabled);
  if (isExtensionValid() && document.body) {
    refreshActiveState();
    syncStatusIndicator();
    if (settings.quizEnabled) scanForTweets();
  }
}

async function init() {
  listenForMessages({
    [MESSAGE_TYPES.ENABLE_AUTO_OPEN]: (_message, sender) => {
      if (isExtensionPageSender(sender)) autoOpen.enable();
    },
  });

  settings = await loadSyncedSettings().catch((error) => {
    logger.warn('Could not load settings, using defaults:', error.message);
    return normalizeSettings({});
  });
  autoOpen.setAllowed(settings.quizEnabled);
  distraction.apply(settings);
  onSyncedSettingsChanged(applySettings);

  if (shouldShowStatusIndicator()) createStatusIndicator(settings.tweetsPerQuiz);
  domObserver.observe(document.querySelector('main') || document.body, {
    childList: true,
    subtree: true,
  });
  stopNavigation = watchNavigation(scanForTweets); // X is a single-page app
  window.addEventListener('scroll', scheduleScrollScan, { passive: true });
  setTimeout(scanForTweets, INITIAL_SCAN_DELAY_MS);
  logger.debug('Content script initialised');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
