import { NextResponse, type NextRequest } from 'next/server';
import { previewServerKey } from '@tipme/domain';
import { createSinglePlaceRedirect } from '@/lib/business/single-place';
import { shortLinkTarget } from '@/lib/handle-redirect';
import { embedCaseTarget } from '@/lib/embed/embed-path';
import { indexNowResponse } from '@/lib/indexnow';
import { gateDecision, PREVIEW_COOKIE } from '@/lib/preview-gate';
import { launchTargetFrom } from '@/lib/display-settings';
import { readDisplaySettings } from '@/lib/display-settings-api';
import { isPayPath } from '@/lib/pay/pay-path';
import { createPayScriptReader, payPageHeaders } from '@/lib/pay/pay-policy';
import { contentSecurityPolicy } from '@/lib/security-headers';
import { isSignInCheckPage } from '@/lib/sign-in-check/site-key';
import { readSignInSiteKey } from '@/lib/sign-in-check/site-key-api';
import { launchDecision, legacyProfileTarget } from '@/lib/production-launch';
import { serverApiOrigin } from '@/lib/server-api-origin';

/**
 * Short links (/kemi → /@kemi; the example people are reserved, so they have none) are a real 308 before anything else. Then, on staging/preview only:
 * when PREVIEW_PASSWORD is set, every page needs the preview ticket. Without it the visitor is
 * sent to the password page (and back afterwards). A business page with one open place is a 307
 * to that place, once the gate has let the visitor through.
 */
const API_ORIGIN = serverApiOrigin({
  // Literal reads: the build inlines NEXT_PUBLIC_API_ORIGIN only where it is named.
  API_INTERNAL_ORIGIN: process.env.API_INTERNAL_ORIGIN,
  NEXT_PUBLIC_API_ORIGIN: process.env.NEXT_PUBLIC_API_ORIGIN,
});

/** The API as the browser reaches it, for page policies. */
const PUBLIC_API_ORIGIN = new URL(
  process.env.NEXT_PUBLIC_API_ORIGIN || 'http://localhost:4000',
).origin;

/** Where the payment page's script comes from (lib/pay/pay-policy.ts). */
const readPayScript = createPayScriptReader({
  read: async () => {
    const response = await fetch(`${API_ORIGIN}/health/release`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok)
      throw new Error(`release lookup failed: ${response.status}`);
    return ((await response.json()) as { data?: unknown }).data;
  },
  apiOrigin: PUBLIC_API_ORIGIN,
  now: Date.now,
});

/** `/b/<business>` with one open place: a real 307 to it (BusinessProfile board). */
const singlePlace = createSinglePlaceRedirect(async (slug) => {
  const password = process.env.PREVIEW_PASSWORD;
  const response = await fetch(
    `${API_ORIGIN}/v1/b/${encodeURIComponent(slug)}`,
    {
      redirect: 'manual',
      signal: AbortSignal.timeout(2000),
      ...(password
        ? { headers: { 'x-tipme-preview-key': previewServerKey(password) } }
        : {}),
    },
  );
  return {
    status: response.status,
    body: response.status === 200 ? await response.json() : null,
  };
});

async function businessRedirect(
  request: NextRequest,
): Promise<NextResponse | null> {
  const place = await singlePlace(
    request.nextUrl.pathname,
    request.nextUrl.searchParams,
  );
  return place ? NextResponse.redirect(new URL(place, request.url), 307) : null;
}

/**
 * The page with, while the bot check is on, a policy that lets Cloudflare Turnstile run: only on the
 * pages that ask for a sign-in code; and the payment page with its own. Each replaces next.config.ts's policy for this one answer.
 */
async function pageResponse(request: NextRequest): Promise<NextResponse> {
  const response = NextResponse.next();
  if (
    isSignInCheckPage(request.nextUrl.pathname) &&
    (await readSignInSiteKey())
  )
    response.headers.set(
      'Content-Security-Policy',
      contentSecurityPolicy({
        apiOrigin: PUBLIC_API_ORIGIN,
        dev: process.env.NODE_ENV === 'development',
        frames: false,
        botCheck: true,
      }),
    );
  // TipMe's own payment page: the partner's script and frames run here and nowhere else.
  if (isPayPath(request.nextUrl.pathname))
    for (const { key, value } of payPageHeaders({
      path: request.nextUrl.pathname,
      host: request.headers.get('host'),
      apiOrigin: PUBLIC_API_ORIGIN,
      script: await readPayScript(),
      dev: process.env.NODE_ENV === 'development',
    }))
      response.headers.set(key, value);
  return response;
}

export async function proxy(request: NextRequest) {
  // /Embed/ada and other casings of the tip button's path: the lower-case page first (review
  // round 3). The redirect has no content and refuses frames; it stays on this site.
  const embedTarget = embedCaseTarget(
    request.nextUrl.pathname,
    request.nextUrl.search,
  );
  if (embedTarget) {
    const toEmbed = NextResponse.redirect(
      new URL(embedTarget, request.nextUrl.origin),
      308,
    );
    toEmbed.headers.set('X-Frame-Options', 'DENY');
    toEmbed.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
    return toEmbed;
  }
  const launch = launchDecision({
    path: request.nextUrl.pathname,
    // Set in admin (owner, 14 Nov 2026, #216); the old setting until then; unreadable, no gate.
    target: launchTargetFrom(await readDisplaySettings(), process.env),
    now: Date.now(),
  });
  if (launch === 'rewrite') {
    const response = NextResponse.rewrite(new URL('/coming-soon', request.url));
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    response.headers.set('CDN-Cache-Control', 'no-store');
    response.headers.set('Vercel-CDN-Cache-Control', 'no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return response;
  }
  if (launch === 'redirect-home')
    return NextResponse.redirect(new URL('/', request.url), 307);

  // The IndexNow key file (lib/indexnow.ts): only while indexing is on, and only at its exact
  // name; anything else falls through to the same not-found page as any unknown address.
  const indexNow = indexNowResponse(
    request.nextUrl.pathname,
    request.method,
    process.env,
  );
  if (indexNow)
    return new NextResponse(indexNow.body, {
      status: indexNow.status,
      headers: indexNow.headers,
    });

  const legacyProfile = legacyProfileTarget(
    request.nextUrl.pathname,
    request.nextUrl.searchParams,
  );
  if (legacyProfile)
    return NextResponse.redirect(new URL(legacyProfile, request.url), 308);

  const short = shortLinkTarget(
    request.nextUrl.pathname,
    request.nextUrl.searchParams,
  );
  if (short) return NextResponse.redirect(new URL(short, request.url), 308);
  const password = process.env.PREVIEW_PASSWORD;
  if (!password)
    return (await businessRedirect(request)) ?? (await pageResponse(request));
  const { pathname, search } = request.nextUrl;
  const decision = gateDecision({
    path: pathname,
    ticket: request.cookies.get(PREVIEW_COOKIE)?.value,
    password,
  });
  if (decision !== 'login') {
    const response =
      (await businessRedirect(request)) ?? (await pageResponse(request));
    response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    // Let through by the visitor's ticket: a shared cache must never hand it to someone without
    // one, so it never goes out public (the /embed page's s-maxage, review round 4). Open files
    // (exempt) keep their own cache.
    if (decision === 'pass')
      response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return response;
  }
  const login = new URL('/preview-login', request.url);
  login.searchParams.set('next', `${pathname}${search}`);
  const toLogin = NextResponse.redirect(login, 303);
  // It depends on the visitor's ticket: never kept by a shared cache, even where the path's own
  // answer may be (the /embed page, decision 10).
  toLogin.headers.set('Cache-Control', 'private, no-store, max-age=0');
  return toLogin;
}

export const config = {
  // Framework assets bypass Proxy; countdown assets and operational metadata are explicitly
  // exempted by launchDecision, while all user-facing routes are held until the launch instant.
  // The Sentry tunnel (next.config.ts) forwards error reports; it is not a page.
  matcher: ['/((?!_next/static|_next/image|sentry-tunnel).*)'],
};
