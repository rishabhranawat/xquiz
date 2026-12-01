// Builds a clean production extension (debug forced off), verifies Chrome Web
// Store hardening checks, and zips dist/ into xquiz-<version>.zip.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import { verifyStoreBuild } from './verify-store-package.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const build = spawnSync(process.execPath, [path.join(root, 'scripts/build.mjs')], {
  stdio: 'inherit',
  env: { ...process.env, XQUIZ_DEBUG: '0' },
});
if (build.status !== 0) process.exit(build.status ?? 1);

const distDir = path.join(root, 'dist');
const { checks, errors } = await verifyStoreBuild(distDir);
if (errors.length) {
  console.error(`Refusing to package: ${errors.length} store hardening error(s):`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}
console.log(`Store hardening checks passed (${checks} checks).`);

const manifest = JSON.parse(await readFile(path.join(distDir, 'manifest.json'), 'utf8'));
if (!/^\d+(\.\d+){0,3}$/.test(manifest.version)) {
  throw new Error(`Invalid manifest version: ${manifest.version}`);
}
const zipPath = path.join(root, `xquiz-${manifest.version}.zip`);

const zip = new AdmZip();
zip.addLocalFolder(distDir);
zip.writeZip(zipPath);
console.log(`Wrote ${path.relative(root, zipPath)}`);
