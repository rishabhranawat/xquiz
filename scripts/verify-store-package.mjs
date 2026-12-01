// Automated Chrome Web Store hardening verifier.
// Checks manifest security, minimal permissions, HTTPS-only host scopes, strict CSP,
// PNG icon dimensions, bundle hygiene (no sourcemaps, dotfiles, eval, innerHTML,
// or external AI endpoints), and store listing metadata before submission.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { referencedFiles } from './manifest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ALLOWED_PERMISSIONS = new Set(['sidePanel', 'storage']);
const ALLOWED_HOSTS = new Set(['https://x.com/*', 'https://twitter.com/*']);
const ALLOWED_EXTENSIONS = new Set(['.json', '.js', '.html', '.css', '.png']);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const FORBIDDEN_BUNDLE_PATTERNS = [
  { name: 'inline source map', pattern: /sourceMappingURL=/i },
  { name: 'eval()', pattern: /\beval\s*\(/ },
  { name: 'new Function()', pattern: /\bnew\s+Function\s*\(/ },
  { name: 'innerHTML assignment', pattern: /\.innerHTML\s*=/ },
  { name: 'outerHTML assignment', pattern: /\.outerHTML\s*=/ },
  { name: 'insertAdjacentHTML', pattern: /\.insertAdjacentHTML\s*\(/ },
  { name: 'document.write', pattern: /\bdocument\.write\s*\(/ },
  { name: 'cloud Gemini endpoint', pattern: /generativelanguage\.googleapis\.com/i },
  { name: 'Google AI Studio key header', pattern: /x-goog-api-key/i },
];

async function walkFiles(dir, base = dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(full, base)));
    } else {
      files.push(path.relative(base, full).replace(/\\/g, '/'));
    }
  }
  return files;
}

function readPngDimensions(buffer) {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/**
 * Verifies a built Chrome extension directory (`dist/`) against CWS hardening rules.
 * @param {string} [distDir]
 * @returns {Promise<{checks: number, errors: string[]}>}
 */
export async function verifyStoreBuild(distDir = path.join(root, 'dist')) {
  const errors = [];
  let checks = 0;
  const check = (condition, message) => {
    checks++;
    if (!condition) errors.push(message);
  };

  const manifestPath = path.join(distDir, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));

  // 1. Manifest version, versioning, minimum Chrome version.
  check(manifest.manifest_version === 3, 'manifest_version must be 3');
  check(/^\d+(\.\d+){0,3}$/.test(manifest.version ?? ''), `Invalid version: ${manifest.version}`);
  check(
    Number(manifest.minimum_chrome_version) >= 116,
    `minimum_chrome_version must be >= 116 (got ${manifest.minimum_chrome_version})`
  );
  check(
    typeof manifest.description === 'string' &&
      manifest.description.length > 0 &&
      manifest.description.length <= 132,
    `manifest.description must be 1..132 chars (got ${manifest.description?.length ?? 0})`
  );

  // 2. Minimal permissions and HTTPS-only hosts.
  const permissions = manifest.permissions ?? [];
  check(
    permissions.every((p) => ALLOWED_PERMISSIONS.has(p)),
    `Unexpected permissions: ${permissions.filter((p) => !ALLOWED_PERMISSIONS.has(p)).join(', ')}`
  );
  for (const host of manifest.host_permissions ?? []) {
    check(ALLOWED_HOSTS.has(host), `Disallowed host_permission: ${host}`);
  }
  for (const cs of manifest.content_scripts ?? []) {
    for (const match of cs.matches ?? []) {
      check(ALLOWED_HOSTS.has(match), `Disallowed content_script match: ${match}`);
    }
  }

  // 3. Strict CSP and no exposed web surfaces.
  const csp = manifest.content_security_policy?.extension_pages ?? '';
  for (const directive of [
    "script-src 'self'",
    "object-src 'none'",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ]) {
    check(csp.includes(directive), `CSP missing required directive: ${directive}`);
  }
  check(!manifest.web_accessible_resources, 'web_accessible_resources must not be declared');
  check(!manifest.externally_connectable, 'externally_connectable must not be declared');

  // 4. Icons exist and match declared PNG dimensions.
  for (const [sizeStr, iconPath] of Object.entries(manifest.icons ?? {})) {
    const size = Number(sizeStr);
    const buf = await readFile(path.join(distDir, iconPath)).catch(() => null);
    const dims = buf ? readPngDimensions(buf) : null;
    check(
      dims && dims.width === size && dims.height === size,
      `Icon ${iconPath} must be a ${size}x${size} PNG (got ${dims ? `${dims.width}x${dims.height}` : 'invalid'})`
    );
  }

  // 5. All files in dist/ are expected, clean, and free of forbidden patterns.
  const files = await walkFiles(distDir);
  const referenced = new Set(referencedFiles(manifest));
  for (const reqFile of referenced) {
    check(files.includes(reqFile), `Manifest references missing file: ${reqFile}`);
  }

  for (const file of files) {
    const base = path.basename(file);
    check(!base.startsWith('.'), `Dotfile found in dist/: ${file}`);
    const ext = path.extname(file);
    check(ALLOWED_EXTENSIONS.has(ext), `Unexpected file extension in dist/: ${file}`);

    if (ext === '.js' || ext === '.html') {
      const content = await readFile(path.join(distDir, file), 'utf8');
      for (const { name, pattern } of FORBIDDEN_BUNDLE_PATTERNS) {
        check(!pattern.test(content), `Forbidden ${name} found in ${file}`);
      }
      if (ext === '.html') {
        check(
          !/<script[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/i.test(content),
          `Inline script in ${file}`
        );
        check(!/\son[a-z]+\s*=/i.test(content), `Inline event handler in ${file}`);
      }
    }
  }

  // 6. Store listing and privacy policy hygiene.
  const privacy = await readFile(path.join(root, 'PRIVACY.md'), 'utf8').catch(() => '');
  check(privacy.length > 100, 'PRIVACY.md must be present and populated');
  check(
    !/api key/i.test(privacy.replace(/no api keys?/gi, '')),
    'PRIVACY.md has stale API key reference'
  );

  const listing = await readFile(path.join(root, 'docs/store-listing.md'), 'utf8').catch(() => '');
  check(listing.length > 100, 'docs/store-listing.md must be present and populated');
  const shortDescMatch = listing.match(/## Short description[^\n]*\n+\s*([^\n]+)/);
  const shortDesc = shortDescMatch?.[1]?.trim() ?? '';
  check(
    shortDesc.length > 0 && shortDesc.length <= 132,
    `Store listing short description must be 1..132 chars (got ${shortDesc.length})`
  );

  return { checks, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { checks, errors } = await verifyStoreBuild();
  if (errors.length) {
    console.error(`Chrome Web Store hardening verification FAILED (${errors.length} issue(s)):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log(`Chrome Web Store hardening verification PASSED (${checks} checks).`);
}
