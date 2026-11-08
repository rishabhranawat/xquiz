import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ext, getApi, hasAlarms, hasNotifications, hasSidePanel } from '../src/shared/browser.js';

afterEach(() => {
  delete globalThis.browser;
  delete globalThis.chrome;
});

test('prefers browser over chrome and resolves lazily', () => {
  assert.equal(getApi(), undefined);
  globalThis.chrome = { id: 'chrome' };
  assert.equal(getApi().id, 'chrome');
  globalThis.browser = { id: 'browser' };
  assert.equal(getApi().id, 'browser');
  assert.equal(ext.id, 'browser');
});

test('ext proxy reads nested APIs and is safe outside an extension', () => {
  assert.equal(ext.runtime, undefined);
  globalThis.chrome = { runtime: { id: 'abc' } };
  assert.equal(ext.runtime.id, 'abc');
});

test('feature detection reflects the available APIs', () => {
  assert.equal(hasSidePanel(), false);
  assert.equal(hasNotifications(), false);
  assert.equal(hasAlarms(), false);

  globalThis.chrome = {
    sidePanel: { open() {}, setOptions() {} },
    notifications: { create() {} },
    alarms: { create() {}, get() {} },
  };
  assert.equal(hasSidePanel(), true);
  assert.equal(hasNotifications(), true);
  assert.equal(hasAlarms(), true);
});
