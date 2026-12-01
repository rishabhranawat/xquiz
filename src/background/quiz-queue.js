/**
 * Queue of generated quizzes waiting to be shown in the side panel.
 * Persisted so quizzes survive service worker restarts.
 */

import { LIMITS, MESSAGE_TYPES, STORAGE_KEYS } from '../shared/constants.js';
import { createStore } from './store.js';
import { addToHistory } from './quiz-history.js';

const EMPTY_QUEUE_MESSAGE = 'Keep scrolling! Quiz will appear after reading more tweets.';

function isValidQueuedQuiz(quiz) {
  return Boolean(
    quiz &&
    typeof quiz === 'object' &&
    typeof quiz.question === 'string' &&
    (quiz.type !== 'multiple_choice' || Array.isArray(quiz.options))
  );
}

const queueStore = createStore(
  STORAGE_KEYS.QUIZ_QUEUE,
  () => [],
  (raw) => (Array.isArray(raw) ? raw.filter(isValidQueuedQuiz) : [])
);

/** In-memory count of quiz generations currently running on-device inference. */
let activeGenerations = 0;

/** Marks the start of an on-device quiz generation; returns true when transitioning idle -> busy. */
export function beginQuizGeneration() {
  activeGenerations++;
  return activeGenerations === 1;
}

/** Marks the end of an on-device quiz generation; returns true when transitioning busy -> idle. */
export function endQuizGeneration() {
  activeGenerations = Math.max(0, activeGenerations - 1);
  return activeGenerations === 0;
}

/** True while at least one quiz is currently being generated on-device. */
export function isQuizGenerating() {
  return activeGenerations > 0;
}

/**
 * Appends a quiz (dropping the oldest when the queue is full).
 * @param {object} quiz
 */
export async function enqueueQuiz(quiz) {
  await queueStore.update((queue) => [...queue, quiz].slice(-LIMITS.MAX_QUEUED_QUIZZES));
}

/** Removes and returns the oldest queued quiz, or null when empty. */
export async function dequeueQuiz() {
  let next = null;
  await queueStore.update(([first = null, ...rest]) => {
    next = first;
    return rest;
  });
  return next;
}

export const messageHandlers = {
  [MESSAGE_TYPES.REQUEST_QUIZ]: async () => {
    const quiz = await dequeueQuiz();
    if (!quiz) {
      return { quiz: null, generating: isQuizGenerating(), message: EMPTY_QUEUE_MESSAGE };
    }
    await addToHistory(quiz);
    return { quiz, generating: isQuizGenerating() };
  },
};
