/**
 * Floating "READING / NOT READING" badge shown in the corner of the page.
 */

const ROOT_ID = 'xquiz-status';
const STYLE_ID = 'xquiz-status-style';

const STYLES = `
#xquiz-status {
  position: fixed !important;
  bottom: 20px !important;
  right: 20px !important;
  background: rgba(10, 10, 10, 0.95) !important;
  border: 1px solid rgba(239, 68, 68, 0.5) !important;
  border-radius: 20px !important;
  padding: 8px 14px !important;
  display: flex !important;
  align-items: center !important;
  gap: 8px !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
  font-size: 12px !important;
  color: #a1a1aa !important;
  z-index: 2147483647 !important;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3) !important;
  transition: all 0.3s ease !important;
  cursor: default !important;
  user-select: none !important;
  pointer-events: auto !important;
}

#xquiz-status:hover {
  background: rgba(20, 20, 20, 0.98) !important;
}

/* Active/Reading state - GREEN */
#xquiz-status.reading {
  border-color: rgba(34, 197, 94, 0.5) !important;
}

#xquiz-status.reading .xquiz-status-dot {
  background: #22c55e !important;
  box-shadow: 0 0 12px rgba(34, 197, 94, 0.8) !important;
  animation: xquiz-flash-green 1s ease-in-out infinite !important;
}

#xquiz-status.reading .xquiz-status-label {
  color: #22c55e !important;
}

/* Inactive/Not Reading state - RED */
#xquiz-status:not(.reading):not(.paused):not(.generating) {
  border-color: rgba(239, 68, 68, 0.5) !important;
}

#xquiz-status:not(.reading):not(.paused):not(.generating) .xquiz-status-dot {
  background: #ef4444 !important;
  box-shadow: 0 0 12px rgba(239, 68, 68, 0.8) !important;
  animation: xquiz-flash-red 1.5s ease-in-out infinite !important;
}

#xquiz-status:not(.reading):not(.paused):not(.generating) .xquiz-status-label {
  color: #ef4444 !important;
}

/* Generating quiz on-device - BLUE SPINNER */
#xquiz-status.generating {
  border-color: rgba(59, 130, 246, 0.6) !important;
}

#xquiz-status.generating .xquiz-status-dot {
  background: transparent !important;
  border: 2px solid rgba(59, 130, 246, 0.3) !important;
  border-top-color: #3b82f6 !important;
  box-shadow: none !important;
  animation: xquiz-spin 0.8s linear infinite !important;
}

#xquiz-status.generating .xquiz-status-label {
  color: #60a5fa !important;
}

/* Quiz mode off (shown only when Distraction mode is active) */
#xquiz-status.paused {
  border-color: rgba(113, 113, 122, 0.45) !important;
}

#xquiz-status.paused .xquiz-status-dot {
  background: #71717a !important;
  box-shadow: none !important;
  animation: none !important;
}

#xquiz-status.paused .xquiz-status-label {
  color: #a1a1aa !important;
}

#xquiz-status .xquiz-status-hidden {
  color: #a1a1aa !important;
  font-size: 11px !important;
}

#xquiz-status:not(.reading):not(.generating) .xquiz-status-count {
  display: none !important;
}

.xquiz-status-dot {
  width: 10px !important;
  height: 10px !important;
  border-radius: 50% !important;
  flex-shrink: 0 !important;
}

/* Phones: sit above X's bottom tab bar (~53px + home indicator) and stay compact. */
@media (max-width: 700px), (hover: none) and (pointer: coarse) {
  #xquiz-status {
    bottom: calc(64px + env(safe-area-inset-bottom, 0px)) !important;
    right: max(8px, env(safe-area-inset-right, 0px)) !important;
    padding: 4px 10px !important;
    gap: 6px !important;
    font-size: 11px !important;
    opacity: 0.92 !important;
    pointer-events: none !important;
  }
  #xquiz-status .xquiz-status-text,
  #xquiz-status .xquiz-status-hidden {
    display: none !important;
  }
}

@keyframes xquiz-flash-green {
  0%, 100% {
    opacity: 1;
    box-shadow: 0 0 12px rgba(34, 197, 94, 0.8);
  }
  50% {
    opacity: 0.7;
    box-shadow: 0 0 20px rgba(34, 197, 94, 1);
  }
}

@keyframes xquiz-flash-red {
  0%, 100% {
    opacity: 1;
    box-shadow: 0 0 8px rgba(239, 68, 68, 0.6);
  }
  50% {
    opacity: 0.5;
    box-shadow: 0 0 4px rgba(239, 68, 68, 0.4);
  }
}

@keyframes xquiz-spin {
  to {
    transform: rotate(360deg);
  }
}

.xquiz-status-text {
  color: #fafafa !important;
  font-weight: 600 !important;
}

.xquiz-status-label {
  font-size: 10px !important;
  font-weight: 600 !important;
  text-transform: uppercase !important;
  letter-spacing: 0.5px !important;
}

.xquiz-status-count {
  color: #3b82f6 !important;
  font-weight: 600 !important;
  background: rgba(59, 130, 246, 0.1) !important;
  padding: 2px 8px !important;
  border-radius: 10px !important;
}
`;

/** @type {HTMLElement | null} */
let root = null;
/** @type {{label: HTMLElement, count: HTMLElement, hidden: HTMLElement} | null} */
let refs = null;

function createChild(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

/**
 * Creates the badge (once). Waits for document.body if it is not ready yet.
 * @param {number} total Tweets needed per quiz.
 */
export function createStatusIndicator(total) {
  if (root?.isConnected) return;
  if (!document.body) {
    setTimeout(() => createStatusIndicator(total), 100);
    return;
  }

  document.getElementById(ROOT_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();

  root = document.createElement('div');
  root.id = ROOT_ID;
  const dot = document.createElement('div');
  dot.className = 'xquiz-status-dot';
  const label = createChild('span', 'xquiz-status-label', 'NOT READING');
  const count = createChild('span', 'xquiz-status-count', `0/${total}`);
  const hidden = createChild('span', 'xquiz-status-hidden', '');
  hidden.hidden = true;
  refs = { label, count, hidden };
  root.append(dot, createChild('span', 'xquiz-status-text', 'XQuiz'), label, count, hidden);

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLES;

  document.head.appendChild(style);
  document.body.appendChild(root);
}

/**
 * Updates the badge state.
 * @param {{active: boolean, quizEnabled?: boolean, generating?: boolean, count: number, total: number, hidden?: number}} state
 */
export function updateStatusIndicator({
  active,
  quizEnabled = true,
  generating = false,
  count,
  total,
  hidden = 0,
}) {
  if (!root || !refs) return;
  const isGenerating = Boolean(quizEnabled && generating);
  const reading = Boolean(quizEnabled && active && !isGenerating);
  root.classList.toggle('reading', reading);
  root.classList.toggle('generating', isGenerating);
  root.classList.toggle('paused', !quizEnabled);
  refs.label.textContent = !quizEnabled
    ? 'QUIZ OFF'
    : isGenerating
      ? 'GENERATING QUIZ…'
      : reading
        ? 'READING'
        : 'NOT READING';
  refs.count.hidden = isGenerating && count === 0;
  refs.count.textContent = `${count}/${total}`;
  refs.hidden.hidden = hidden === 0;
  refs.hidden.textContent = `${hidden} hidden`;
}

/** Re-creates the badge if the page removed it. */
export function ensureStatusIndicator(state) {
  if (root?.isConnected) return;
  createStatusIndicator(state.total);
  updateStatusIndicator(state);
}

export function removeStatusIndicator() {
  root?.remove();
  document.getElementById(STYLE_ID)?.remove();
  root = null;
  refs = null;
}
