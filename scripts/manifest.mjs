// Pure manifest helpers (no I/O) so they can be unit tested.

/**
 * Every file path a manifest references, for build-time verification.
 * @param {object} manifest
 * @returns {string[]}
 */
export function referencedFiles(manifest) {
  return [
    manifest.background?.service_worker,
    manifest.side_panel?.default_path,
    ...(manifest.content_scripts ?? []).flatMap((entry) => [
      ...(entry.js ?? []),
      ...(entry.css ?? []),
    ]),
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
  ].filter(Boolean);
}
