/**
 * Pure parsing/validation of the model's quiz output (no chrome/DOM APIs).
 *
 * The on-device model is constrained to JSON via a schema, so the happy path is
 * a plain JSON.parse. A minimal fallback handles the two failure modes seen in
 * practice: markdown code fences and trailing commas.
 */

import { QUIZ_TYPES } from '../shared/constants.js';

const TRUE_FALSE_OPTIONS = ['True', 'False'];
const MAX_QUESTION_LENGTH = 500;
const MAX_OPTION_LENGTH = 300;
const MAX_ANSWER_LENGTH = 120;
const MAX_EXPLANATION_LENGTH = 1000;
const MAX_OPTIONS_COUNT = 4;

/** Removes a surrounding ```json ... ``` fence, if any. */
function stripCodeFence(text) {
  const match = text.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1] : text.trim();
}

/**
 * Removes trailing commas before `}` / `]`, leaving string contents untouched.
 * Linear-time index scan to avoid O(n^2) slicing on malformed inputs.
 * @param {string} json
 */
export function removeTrailingCommas(json) {
  let out = '';
  let inString = false;
  for (let i = 0; i < json.length; i++) {
    const char = json[i];
    if (inString) {
      out += char;
      if (char === '\\') out += json[++i] ?? '';
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
      out += char;
    } else if (char === ',') {
      let next = i + 1;
      while (next < json.length && /\s/.test(json[next])) next++;
      if (json[next] !== '}' && json[next] !== ']') out += char;
    } else {
      out += char;
    }
  }
  return out;
}

/**
 * Parses model output as JSON, repairing code fences / stray text around the
 * object and trailing commas if the first attempt fails.
 * @param {string} text
 * @returns {unknown}
 * @throws {Error} when the text cannot be parsed.
 */
export function parseJsonLoose(text) {
  const unfenced = stripCodeFence(String(text ?? ''));
  try {
    return JSON.parse(unfenced);
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    const candidate = start !== -1 && end > start ? unfenced.slice(start, end + 1) : unfenced;
    try {
      return JSON.parse(removeTrailingCommas(candidate));
    } catch {
      throw new Error('Invalid JSON response from on-device AI. Please try again.');
    }
  }
}

/**
 * Checks and normalizes a parsed quiz so the UI can rely on its shape.
 * Enforces max field lengths and answer validity for each quiz format.
 * @param {any} raw
 * @returns {{type: string, question: string, options: string[] | null,
 *   answer: string, explanation: string}}
 * @throws {Error} when required fields are missing or inconsistent.
 */
export function validateQuiz(raw) {
  const invalid = (reason) => new Error(`Invalid quiz from on-device AI: ${reason}`);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid('not an object');

  const { type, question, answer } = raw;
  if (!Object.values(QUIZ_TYPES).includes(type)) throw invalid(`unknown type "${type}"`);
  if (typeof question !== 'string' || !question.trim()) throw invalid('missing question');
  if (typeof answer !== 'string' || !answer.trim()) throw invalid('missing answer');

  const trimmedQuestion = question.trim().slice(0, MAX_QUESTION_LENGTH);
  let normalizedAnswer = answer.trim().slice(0, MAX_ANSWER_LENGTH);
  let options = null;

  if (type === QUIZ_TYPES.TRUE_FALSE) {
    options = TRUE_FALSE_OPTIONS;
    const lower = normalizedAnswer.toLowerCase();
    if (lower !== 'true' && lower !== 'false') throw invalid('invalid true/false answer');
    normalizedAnswer = lower;
  } else if (type === QUIZ_TYPES.MULTIPLE_CHOICE) {
    if (!Array.isArray(raw.options) || raw.options.length < 2) throw invalid('missing options');
    options = raw.options
      .slice(0, MAX_OPTIONS_COUNT)
      .map((o) => String(o).slice(0, MAX_OPTION_LENGTH));
    const letter = normalizedAnswer.toLowerCase().charAt(0);
    const index = letter.charCodeAt(0) - 97;
    if (index < 0 || index >= options.length) throw invalid('invalid multiple choice answer');
    normalizedAnswer = letter;
  }

  return {
    type,
    question: trimmedQuestion,
    options,
    answer: normalizedAnswer,
    explanation:
      typeof raw.explanation === 'string'
        ? raw.explanation.trim().slice(0, MAX_EXPLANATION_LENGTH)
        : '',
  };
}

/**
 * Parses and validates raw model text into a quiz.
 * @param {string} text
 */
export function parseQuizResponse(text) {
  return validateQuiz(parseJsonLoose(text));
}
