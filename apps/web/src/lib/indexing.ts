// The one switch for search indexing. Its own module (no imports) so the proxy can read it without
// pulling in the sitemap's careers files (seo.ts re-exports it).

/** On only when explicitly enabled AND this copy is not behind the preview password. */
export function indexingEnabled(
  env: Record<string, string | undefined>,
): boolean {
  return env['SITE_INDEXING'] === 'on' && !env['PREVIEW_PASSWORD'];
}
