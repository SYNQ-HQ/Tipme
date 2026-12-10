import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { STUDIO_EMBED_ORIGINS } from '@tipme/contracts';
import {
  PUBLIC_PAGE_SOURCE,
  STUDIO_PREVIEW_SOURCE,
  contentSecurityPolicy,
  securityHeaders,
} from '../src/lib/security-headers.ts';

// The Content-Security-Policy (threat model X1). Page Studio videos (plan Task 8) open in a frame
// after the visitor taps play; only the public page may frame them. Every page frames this site and
// blob: documents (giving previews, spec §6.5).

const API = 'https://api.tipme.example';
const directives = (csp) =>
  new Map(
    csp.split(';').map((d) => {
      const [name, ...values] = d.trim().split(/\s+/);
      return [name, values];
    }),
  );

test('the CSP frames the allow-listed embed origins only on the public page', () => {
  const page = directives(
    contentSecurityPolicy({ apiOrigin: API, dev: false, frames: true }),
  );
  // Plus this site and blob: documents: Next.js keeps the first page's policy across client
  // navigations, so an in-app link from a public page must still frame a giving preview.
  assert.deepEqual(page.get('frame-src'), [
    ...STUDIO_EMBED_ORIGINS,
    "'self'",
    'blob:',
  ]);
  assert.deepEqual([...STUDIO_EMBED_ORIGINS].sort(), [
    'https://audiomack.com',
    'https://www.tiktok.com',
    'https://www.youtube-nocookie.com',
  ]);
  // Everywhere else: this site and blob: frames only (document previews, spec §6.5).
  const elsewhere = directives(
    contentSecurityPolicy({ apiOrigin: API, dev: false, frames: false }),
  );
  assert.deepEqual(elsewhere.get('frame-src'), ["'self'", 'blob:']);
  assert.deepEqual(elsewhere.get('default-src'), ["'self'"]);
});

test('framing changes nothing else in the policy', () => {
  const base = directives(
    contentSecurityPolicy({ apiOrigin: API, dev: false, frames: false }),
  );
  const page = directives(
    contentSecurityPolicy({ apiOrigin: API, dev: false, frames: true }),
  );
  page.delete('frame-src');
  base.delete('frame-src');
  assert.deepEqual(page, base);
  assert.deepEqual(base.get('frame-ancestors'), ["'none'"]);
  assert.deepEqual(base.get('object-src'), ["'none'"]);
  assert.deepEqual(base.get('script-src'), ["'self'", "'unsafe-inline'"]);
  assert.deepEqual(base.get('img-src'), ["'self'", 'data:', 'blob:', API]);
  // No video site may be reached by a script, an image or a font: frames only.
  for (const [name, values] of base)
    for (const origin of STUDIO_EMBED_ORIGINS)
      assert.ok(!values.includes(origin), `${name} lists ${origin}`);
  assert.deepEqual(
    directives(
      contentSecurityPolicy({ apiOrigin: API, dev: true, frames: false }),
    ).get('script-src'),
    ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
  );
});

test('next.config applies the framing policy to /@username only, after the site-wide one', () => {
  assert.equal(PUBLIC_PAGE_SOURCE, '/@:handle');
  const config = readFileSync(
    new URL('../next.config.ts', import.meta.url),
    'utf8',
  );
  const all = config.indexOf("source: '/:path*'");
  const pub = config.indexOf('source: PUBLIC_PAGE_SOURCE');
  // Next.js: when two entries set one header for a path, the later one wins.
  assert.ok(all > 0 && pub > all, 'the public page entry comes after /:path*');
});

test('only the Page Studio preview may be framed, and only by this site (styles plan Task 12)', () => {
  const header = (headers, key) => headers.find((h) => h.key === key)?.value;
  const site = securityHeaders({ apiOrigin: API, dev: false, frames: false });
  assert.equal(header(site, 'X-Frame-Options'), 'DENY');
  assert.deepEqual(
    directives(header(site, 'Content-Security-Policy')).get('frame-ancestors'),
    ["'none'"],
  );
  const preview = securityHeaders({
    apiOrigin: API,
    dev: false,
    frames: false,
    framedBySelf: true,
  });
  assert.equal(header(preview, 'X-Frame-Options'), 'SAMEORIGIN');
  const csp = directives(header(preview, 'Content-Security-Policy'));
  assert.deepEqual(csp.get('frame-ancestors'), ["'self'"]);
  // Nothing else in the policy moves.
  const base = directives(header(site, 'Content-Security-Policy'));
  csp.delete('frame-ancestors');
  base.delete('frame-ancestors');
  assert.deepEqual(csp, base);
  assert.equal(STUDIO_PREVIEW_SOURCE, '/studio-preview');
  const config = readFileSync(
    new URL('../next.config.ts', import.meta.url),
    'utf8',
  );
  const all = config.indexOf("source: '/:path*'");
  const own = config.indexOf('source: STUDIO_PREVIEW_SOURCE');
  assert.ok(all > 0 && own > all, 'the preview entry comes after /:path*');
});
