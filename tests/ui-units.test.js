// DOM unit tests for status-indicator, auto-open, and quiz-view using a
// lightweight in-memory DOM shim (no extra dev dependencies required).

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

class FakeClassList {
  constructor() {
    this.set = new Set();
  }
  add(...names) {
    names.forEach((n) => this.set.add(n));
  }
  remove(...names) {
    names.forEach((n) => this.set.delete(n));
  }
  toggle(name, force) {
    const on = force === undefined ? !this.set.has(name) : Boolean(force);
    if (on) this.set.add(name);
    else this.set.delete(name);
    return on;
  }
  contains(name) {
    return this.set.has(name);
  }
}

class FakeElement {
  constructor(tag, id = '') {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.classList = new FakeClassList();
    this.className = '';
    this._textContent = '';
    this.value = '';
    this.hidden = false;
    this.disabled = false;
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.isConnected = false;
    this.focused = false;
  }
  get textContent() {
    return this._textContent;
  }
  set textContent(value) {
    this._textContent = value == null ? '' : String(value);
  }
  get className() {
    return [...this.classList.set].join(' ');
  }
  set className(value) {
    this.classList.set = new Set(
      String(value || '')
        .split(/\s+/)
        .filter(Boolean)
    );
  }
  append(...nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      node.isConnected = this.isConnected;
      this.children.push(node);
    }
  }
  appendChild(node) {
    this.append(node);
    return node;
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
    this.isConnected = false;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  click() {
    for (const fn of this.listeners.get('click') ?? []) fn({ target: this });
  }
  focus() {
    this.focused = true;
  }
  matches(selector) {
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    if (selector.startsWith('#')) return this.id === selector.slice(1);
    return this.tagName === selector.toUpperCase();
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

function createFakeDocument(elementsById = {}) {
  const head = new FakeElement('head');
  head.isConnected = true;
  const body = new FakeElement('body');
  body.isConnected = true;
  const byId = new Map(Object.entries(elementsById));

  const doc = {
    head,
    body,
    createElement: (tag) => new FakeElement(tag),
    getElementById: (id) => {
      if (byId.has(id)) return byId.get(id);
      return body.querySelector(`#${id}`) ?? head.querySelector(`#${id}`);
    },
  };
  return doc;
}

afterEach(() => {
  delete globalThis.document;
  delete globalThis.window;
  delete globalThis.chrome;
});

test('status-indicator transitions cleanly between READING, GENERATING QUIZ, and QUIZ OFF', async () => {
  globalThis.document = createFakeDocument();
  const { createStatusIndicator, updateStatusIndicator, removeStatusIndicator } = await import(
    `../src/content/status-indicator.js?ui=${Math.random()}`
  );

  createStatusIndicator(5);
  const root = document.getElementById('xquiz-status');
  assert.ok(root);

  updateStatusIndicator({ active: true, quizEnabled: true, generating: false, count: 3, total: 5 });
  assert.equal(root.classList.contains('reading'), true);
  assert.equal(root.querySelector('.xquiz-status-label').textContent, 'READING');
  assert.equal(root.querySelector('.xquiz-status-count').textContent, '3/5');
  assert.equal(root.querySelector('.xquiz-status-count').hidden, false);

  // During inference with count 0: show GENERATING QUIZ… and hide 0/5.
  updateStatusIndicator({ active: true, quizEnabled: true, generating: true, count: 0, total: 5 });
  assert.equal(root.classList.contains('generating'), true);
  assert.equal(root.classList.contains('reading'), false);
  assert.equal(root.querySelector('.xquiz-status-label').textContent, 'GENERATING QUIZ…');
  assert.equal(root.querySelector('.xquiz-status-count').hidden, true);

  // If user keeps scrolling while generating, count reappears at 1/5.
  updateStatusIndicator({ active: true, quizEnabled: true, generating: true, count: 1, total: 5 });
  assert.equal(root.querySelector('.xquiz-status-count').hidden, false);
  assert.equal(root.querySelector('.xquiz-status-count').textContent, '1/5');

  // Quiz mode off with distraction mode active: muted QUIZ OFF + hidden count.
  updateStatusIndicator({ active: false, quizEnabled: false, count: 0, total: 5, hidden: 4 });
  assert.equal(root.classList.contains('paused'), true);
  assert.equal(root.querySelector('.xquiz-status-label').textContent, 'QUIZ OFF');
  assert.equal(root.querySelector('.xquiz-status-hidden').hidden, false);
  assert.equal(root.querySelector('.xquiz-status-hidden').textContent, '4 hidden');

  removeStatusIndicator();
  assert.equal(document.getElementById('xquiz-status'), null);
});

test('auto-open detaches when disallowed (Quiz mode off) and stops permanently when unsupported', async () => {
  const listeners = new Map();
  let openRequests = 0;
  globalThis.window = {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
  };
  globalThis.chrome = {
    runtime: {
      id: 'self',
      sendMessage: async () => {
        openRequests++;
        return { unsupported: true };
      },
    },
  };

  const { createAutoOpen } = await import(`../src/content/auto-open.js?ui=${Math.random()}`);
  const autoOpen = createAutoOpen({ supported: true });
  autoOpen.setAllowed(false);
  assert.equal(listeners.size, 0);

  autoOpen.enable();
  assert.equal(listeners.size, 0, 'enable() stays detached while Quiz mode is off');

  autoOpen.setAllowed(true);
  assert.equal(listeners.has('pointerdown'), true);

  await listeners.get('pointerdown')();
  assert.equal(openRequests, 1);

  // Once unsupported is reported (Safari), re-enabling is a permanent no-op.
  autoOpen.enable();
  assert.equal(listeners.size, 0);
});

test('quiz-view manages generating spinner, quiz interaction, and Quiz mode off state', async () => {
  const ids = [
    'notification-dot',
    'quiz-loading',
    'empty-state',
    'open-settings-inline',
    'quiz-card',
    'quiz-type',
    'quiz-question',
    'options-container',
    'fill-blank-container',
    'fill-blank-input',
    'submit-fill-blank',
    'result',
    'result-icon',
    'result-text',
    'explanation',
    'next-btn',
    'tweet-counter',
    'counter-bar',
    'tweets-seen',
    'tweets-needed',
  ];
  const map = Object.fromEntries(ids.map((id) => [id, new FakeElement('div', id)]));
  const emptyText = new FakeElement('p');
  emptyText.className = 'empty-text';
  const emptySubtext = new FakeElement('p');
  emptySubtext.className = 'empty-subtext';
  map['empty-state'].append(emptyText, emptySubtext);
  map['tweets-needed'].textContent = '5';
  globalThis.document = createFakeDocument(map);

  const answers = [];
  const { createQuizView } = await import(`../src/sidepanel/quiz-view.js?ui=${Math.random()}`);
  const view = createQuizView({
    onAnswer: async (ok) => answers.push(ok),
    onNext: async () => {},
  });

  // Generating hides empty state and 0/5 counter.
  view.setGenerating(true);
  assert.equal(map['quiz-loading'].classList.contains('hidden'), false);
  assert.equal(map['empty-state'].classList.contains('hidden'), true);
  assert.equal(map['tweet-counter'].classList.contains('hidden'), true);

  // Reading a tweet toward the next batch while generating reveals 1/5.
  view.updateProgress(1, 5);
  assert.equal(map['tweet-counter'].classList.contains('hidden'), false);
  assert.equal(map['tweets-seen'].textContent, '1');

  // Showing a quiz renders options and grades answers cleanly.
  view.setGenerating(false);
  view.show({
    type: 'multiple_choice',
    question: 'What shipped?',
    options: ['a) Alpha', 'b) Beta', 'c) Gamma', 'd) Delta'],
    answer: 'b',
    explanation: 'Tweet said Beta.',
  });
  assert.equal(map['quiz-card'].classList.contains('hidden'), false);
  assert.equal(map['options-container'].children.length, 4);

  await map['options-container'].children[1].click();
  assert.deepEqual(answers, [true]);
  assert.equal(map['result-text'].textContent, 'Correct!');

  // Turning Quiz mode off resets card and shows inline Open Settings button.
  view.setQuizEnabled(false);
  assert.equal(map['quiz-card'].classList.contains('hidden'), true);
  assert.equal(map['empty-state'].classList.contains('hidden'), false);
  assert.equal(emptyText.textContent, 'Quiz mode is off');
  assert.equal(map['open-settings-inline'].classList.contains('hidden'), false);
});
