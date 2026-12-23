import { STUDIO_EMBED_ORIGINS } from '@tipme/contracts';
import { TURNSTILE_ORIGIN } from './sign-in-check/turnstile.ts';

/**
 * The public page's path before the rewrite (next.config.ts), where a Page Studio video may open
 * a frame. Headers match the address the browser asked for. Campaign pages (/@username/<ending>)
 * show the standard page, so they keep the site-wide policy.
 */
export const PUBLIC_PAGE_SOURCE = '/@:handle';

/**
 * Page Studio's preview document (styles plan Task 12): the editor draws the person's page in a
 * frame of this one route, so each style's layout follows the preview's width. Only this site may
 * frame it (`frame-ancestors 'self'`, SAMEORIGIN); every other page still refuses all framing.
 */
export const STUDIO_PREVIEW_SOURCE = '/studio-preview';

/**
 * The tip button's frame and script (public API step 7): the only paths any site may frame
 * (`frame-ancestors *`, no X-Frame-Options). Exactly one segment, `/embed/<handle>` and
 * `/embed/v1.js`: bare `/embed` and anything deeper (Next's 404, with the site header) stay refused.
 */
export const EMBED_SOURCE = '/embed/:handle';

/**
 * Every other path. Next.js cannot take a header away per path, so the site-wide entry skips
 * `/embed/<one segment>` instead of being overridden there; together with EMBED_SOURCE it covers
 * every path once.
 */
export const SITE_SOURCE = '/((?!embed/[^/]+$).*)';

/** The frozen embed script: cached for a year and loadable by any site with SRI (CORS). */
export const EMBED_SCRIPT_SOURCE = '/embed/v1.js';

/**
 * The build's own font and picture files. The payment partner's card boxes, frames on its address,
 * load our font from here (lib/pay/box-look.ts), which a browser allows only with CORS.
 */
export const FONT_SOURCE = '/_next/static/media/:file*';

/**
 * The Content-Security-Policy. Inline scripts/styles are required by statically rendered Next.js
 * pages (nonces would force dynamic rendering; deferred, threat model X1); every other resource
 * class is restricted, and the browser may reach only this site and the configured API origin.
 *
 * `frames`: the public page only. A Page Studio video is a frame from one of STUDIO_EMBED_ORIGINS,
 * loaded when the visitor taps play (plan Task 8). Every page, the public one too, frames this
 * site's own pages plus `blob:` documents, so a giving document preview can show in an iframe
 * (spec §6.5); Next.js keeps the first page's policy across client navigations, so a person who
 * came in through a public page still sees one.
 */
export function contentSecurityPolicy({
  apiOrigin,
  dev,
  frames,
  framedBySelf = false,
  framedByAnyone = false,
  botCheck = false,
  payment,
}: {
  apiOrigin: string;
  dev: boolean;
  frames: boolean;
  /** The Studio preview only: this site may frame it. */
  framedBySelf?: boolean;
  /** `/embed/…` only (public API step 7): any site may frame it. */
  framedByAnyone?: boolean;
  /** Pages asking for a sign-in code, while the bot check is on (proxy.ts): Cloudflare Turnstile. */
  botCheck?: boolean;
  /**
   * TipMe's own payment page only (lib/pay/pay-policy.ts, proxy.ts): the partner's script and its
   * frames, nothing else in a frame, and only the calls the page makes.
   */
  payment?: { script: string | null; connect: string[] };
}): string {
  const cloudflare = botCheck ? ` ${TURNSTILE_ORIGIN}` : '';
  const partner = payment?.script ? ` ${payment.script}` : '';
  return [
    "default-src 'self'",
    // React's development build needs eval() for its debugging tools; production never does.
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}${cloudflare}${partner}`,
    "style-src 'self' 'unsafe-inline'",
    // Uploaded profile and Studio photos are served by the API (/v1/avatars/..., /v1/studio-images/...).
    `img-src 'self' data: blob: ${apiOrigin}`,
    "font-src 'self' data:",
    `connect-src ${payment ? payment.connect.join(' ') || "'none'" : `'self' ${apiOrigin}`}`,
    "media-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    payment
      ? `frame-src ${payment.script ?? "'none'"}`
      : `frame-src ${frames ? `${STUDIO_EMBED_ORIGINS.join(' ')} ` : ''}'self' blob:${cloudflare}`,
    `frame-ancestors ${framedByAnyone ? '*' : framedBySelf ? "'self'" : "'none'"}`,
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

/**
 * Every response's security headers; `frames`, `framedBySelf` and `framedByAnyone` as in
 * contentSecurityPolicy. Framed by anyone, X-Frame-Options is left out (it has no "any site").
 */
export function securityHeaders(options: {
  apiOrigin: string;
  dev: boolean;
  frames: boolean;
  framedBySelf?: boolean;
  framedByAnyone?: boolean;
}): { key: string; value: string }[] {
  return [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    ...(options.framedByAnyone
      ? []
      : [
          {
            key: 'X-Frame-Options',
            value: options.framedBySelf ? 'SAMEORIGIN' : 'DENY',
          },
        ]),
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(options) },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    },
  ];
}

/**
 * The /embed page's cache (decision 10): browsers keep it a minute, shared caches five. Safe to
 * share: the page reads no cookie or session and sets none; it shows only the public page, the
 * switch and the page's payment mode, the same for every visitor. A paused or closed page can
 * show as open for up to five minutes, and the other way round. v1.js keeps its own year (its
 * entry comes later and wins).
 */
export const EMBED_PAGE_HEADERS = [
  { key: 'Cache-Control', value: 'public, max-age=60, s-maxage=300' },
];

/** The embed script's extra headers (decision 10): a year's cache, and CORS for SRI. */
export const EMBED_SCRIPT_HEADERS = [
  { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
  { key: 'Access-Control-Allow-Origin', value: '*' },
  { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
];

/**
 * next.config.ts `headers()`: when two entries set one header for a path, the later one wins, so
 * the public page and the Studio preview come after the site-wide entry.
 */
export function routeHeaders({
  apiOrigin,
  dev,
}: {
  apiOrigin: string;
  dev: boolean;
}): { source: string; headers: { key: string; value: string }[] }[] {
  return [
    {
      source: SITE_SOURCE,
      headers: securityHeaders({ apiOrigin, dev, frames: false }),
    },
    {
      source: EMBED_SOURCE,
      headers: securityHeaders({
        apiOrigin,
        dev,
        frames: false,
        framedByAnyone: true,
      }),
    },
    { source: EMBED_SOURCE, headers: EMBED_PAGE_HEADERS },
    { source: EMBED_SCRIPT_SOURCE, headers: EMBED_SCRIPT_HEADERS },
    {
      source: FONT_SOURCE,
      headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
    },
    // The public page may also frame a Page Studio video.
    {
      source: PUBLIC_PAGE_SOURCE,
      headers: securityHeaders({ apiOrigin, dev, frames: true }),
    },
    // Page Studio's preview: only this site may frame it (the editor's live preview).
    {
      source: STUDIO_PREVIEW_SOURCE,
      headers: securityHeaders({
        apiOrigin,
        dev,
        frames: false,
        framedBySelf: true,
      }),
    },
  ];
}
