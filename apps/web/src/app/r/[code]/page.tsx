import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { safeNextPath } from '@tipme/contracts';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { PubFrame } from '@/components/pub/pub-frame';
import { pubButton } from '@/components/pub/pub-parts';
import { AccountPosterFrame } from '@/components/account-poster/account-poster';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { referralLinkThrough } from '@/lib/referral-flow';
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
 * the device script, tells the server, then moves on. Only the TipMe logo (the header's, the menu
 * and footer stepping aside) is shown, and the page is the same for every code. Without
 * JavaScript a meta refresh sends the browser through the API's own link, which sets the cookie
 * and redirects; with it, the page uses that same link when the visit could not be confirmed.
 */
type Params = Promise<{ code: string }>;
type Query = Promise<{ next?: string | string[] }>;

/** The logo and the one line: what the prerendered shell holds, and what the link shows. */
function Stage({ children }: { children?: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="referral-visit">
      <p className="referral-visit__line">Taking you to TipMe…</p>
      {children}
    </main>
  );
}

/**
 * The same, in the poster style (the account board's A12, approved 15 Dec 2026): the logo-only
 * header, one beating heart (still under reduced motion) and the one line. Same for every code.
 */
function PosterStage({ children }: { children?: ReactNode }) {
  return (
    <AccountPosterFrame set="link" label="referral">
      <div className="acx-ref" role="status">
        <span className="acx-ref__heart" aria-hidden="true">
          <svg viewBox="0 0 32 30" width="64" height="60" focusable="false">
            <path
              fill="currentColor"
              d="M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z"
            />
          </svg>
        </span>
        <p>Taking you to TipMe…</p>
        {children}
      </div>
    </AccountPosterFrame>
  );
}

/**
 * The same, redesigned (approved on the review board, 25 Dec 2026): a welcome, with the heart. The
 * same for every code, so it never says whether one is real.
 */
function RedesignStage({ children }: { children?: ReactNode }) {
  return (
    <PubFrame tone="join" label="referral" bare>
      <div className="pub-hello">
        <HeartButton mood="glad" />
        <div role="status">
          <h1>Welcome to TipMe</h1>
          <p>
            Come on in{' '}
            <span className="pub-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </p>
        </div>
        {children}
      </div>
    </PubFrame>
  );
}

const STAGES = { redesign: RedesignStage, poster: PosterStage, today: Stage };
type Look = keyof typeof STAGES;

/** The address is read inside Suspense, so the page's frame shows at once. */
async function LinkBody({
  params,
  query,
  look,
}: {
  params: Params;
  query: Query;
  look: Look;
}) {
  const [{ code }, { next: asked }] = await Promise.all([params, query]);
  const next = safeNextPath(typeof asked === 'string' ? asked : null);
  const through = referralLinkThrough(API_ORIGIN, code, next);
  const Frame = STAGES[look];
  return (
    <Frame>
      <noscript>
        <meta httpEquiv="refresh" content={`0;url=${through}`} />
        <a
          className={look === 'redesign' ? pubButton() : 'referral-visit__link'}
          href={through}
        >
          Continue to TipMe
        </a>
      </noscript>
      <ReferralVisit code={code} next={next} through={through} />
    </Frame>
  );
}

// The page waits for the dashboard_poster switch (kept 15 seconds per web instance, as for /give),
// so it is rendered for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

/**
 * The poster hand-off while the dashboard_poster switch is on, or for a person on the preview list
 * who chose it; today's otherwise, and on a failed read (getGivePosterOn, as /give). The redesign
 * comes first while its own dashboard_redesign switch is on. The visit, the device script, the cookie link and the move on are the same in all (ReferralVisit).
 */
export default async function ReferralLinkPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Query;
}) {
  const look: Look = (await getPublicRedesignOn())
    ? 'redesign'
    : (await getGivePosterOn())
      ? 'poster'
      : 'today';
  const Frame = STAGES[look];
  return (
    <Suspense fallback={<Frame />}>
      <LinkBody params={params} query={searchParams} look={look} />
    </Suspense>
  );
}
