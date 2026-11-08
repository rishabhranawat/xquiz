import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { referencedFiles } from '../scripts/manifest.mjs';

const manifest = JSON.parse(await readFile(new URL('../src/manifest.json', import.meta.url)));

test('referencedFiles lists the worker, side panel, content scripts and icons', () => {
  const files = referencedFiles(manifest);
  for (const file of [
    'background/service-worker.js',
    'sidepanel/index.html',
    'content/content.js',
    'icons/icon128.png',
  ]) {
    assert.ok(files.includes(file), file);
  }
});

test('tolerates a manifest without optional keys', () => {
  assert.deepEqual(referencedFiles({ manifest_version: 3, name: 'x', version: '1' }), []);
});
