import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { safeNextPath } from '@tipme/contracts';
import { Wordmark } from '@/components/brand';
import { ReferralVisit } from './referral-visit';

export const metadata: Metadata = {
  title: 'TipMe',
  robots: { index: false, follow: false },
  // The code is in the address; never pass it on.
  referrer: 'no-referrer',
};

const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * A referral link (spec 2026-12-08-referral-links-design §5). Not a bare redirect: the page runs
 * the device script, tells the server, then moves on. Only the TipMe logo is shown, and it is
 * identical for every code, so it never reveals whether one exists. Without JavaScript a meta
 * refresh sends the browser through the API's own link, which sets the cookie and redirects.
 */
type Params = Promise<{ code: string }>;
type Query = Promise<{ next?: string | string[] }>;

/** The logo and the one line: what the prerendered shell holds, and what the link shows. */
function Stage({ children }: { children?: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="referral-visit">
      <Wordmark className="referral-visit__mark" />
      <p className="referral-visit__line">Taking you to TipMe…</p>
      {children}
    </main>
  );
}

/** The address is read inside Suspense, so the shell above is prerendered. */
async function LinkBody({ params, query }: { params: Params; query: Query }) {
  const [{ code }, { next: asked }] = await Promise.all([params, query]);
  const next = safeNextPath(typeof asked === 'string' ? asked : null);
  const through = `${API_ORIGIN}/v1/referrals/r/${encodeURIComponent(code)}?next=${encodeURIComponent(next)}`;
  return (
    <Stage>
      <noscript>
        <meta httpEquiv="refresh" content={`0;url=${through}`} />
        <a className="referral-visit__link" href={through}>
          Continue to TipMe
        </a>
      </noscript>
      <ReferralVisit code={code} next={next} />
    </Stage>
  );
}

export default function ReferralLinkPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Query;
}) {
  return (
    <Suspense fallback={<Stage />}>
      <LinkBody params={params} query={searchParams} />
    </Suspense>
  );
}
