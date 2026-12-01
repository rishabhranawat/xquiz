/**
 * XQuiz background service worker (entry point).
 *
 * Composition root only: registers listeners synchronously (required for MV3)
 * and merges each feature module's `messageHandlers` into one router with
 * strict content-script vs. extension-page privilege separation.
 * State is persisted by the feature modules, so nothing here relies on the
 * worker staying alive.
 */

import { MESSAGE_TYPES } from '../shared/constants.js';
import { registerMessageRouter } from '../shared/messaging.js';
import { messageHandlers as quizGeneratorHandlers } from './quiz-generator.js';
import { messageHandlers as quizHistoryHandlers } from './quiz-history.js';
import { messageHandlers as quizQueueHandlers } from './quiz-queue.js';
import {
  messageHandlers as settingsHandlers,
  registerSettingsMigration,
} from './settings-handlers.js';
import { messageHandlers as sidePanelHandlers, registerSidePanel } from './side-panel.js';
import { messageHandlers as statsHandlers } from './stats.js';
import { messageHandlers as tweetHistoryHandlers } from './tweet-history.js';

registerSidePanel();
registerSettingsMigration();

registerMessageRouter(
  {
    ...quizGeneratorHandlers,
    ...quizQueueHandlers,
    ...quizHistoryHandlers,
    ...tweetHistoryHandlers,
    ...statsHandlers,
    ...settingsHandlers,
    ...sidePanelHandlers,
  },
  {
    // Only these two endpoints may be invoked by the x.com content script.
    // Every other handler is restricted to privileged extension pages.
    contentTypes: [MESSAGE_TYPES.TWEETS_COLLECTED, MESSAGE_TYPES.OPEN_SIDE_PANEL],
  }
);
