import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import type { PublicGivingPage } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Wordmark } from '@/components/brand';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { GiveForm } from '@/components/giving/give-form';
import { GivingLook } from '@/components/giving/giving-look';
import { GivingUnavailable } from '@/components/giving/giving-unavailable';
import { Sticker } from '@/components/landing/sticker';
import type { givingLook } from '@/lib/giving/giving-look-css';
import { panelWearsLook, sayParts } from '@/lib/giving/give-poster';
import './give-poster.css';

// The poster public giving page (the Giving board's G2, approved 15 Dec 2026: L2 on the calm base
// scene, light or dark as the device is), behind the dashboard_poster switch. Presentation only:
// the steps are today's GiveForm, unchanged (every read, amount rule, field check, gift start,
// idempotency key and refusal), restyled by give-poster.css under .gvp. Public: nothing from the
// dashboard's shell or sign-in. The header is the TipMe logo alone (board Q5, the tip-page rule).

const COPY = GIVING_COPY.page;

/** The board's four-point star in the chip (STAR). Decoration. */
function Star() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"
      />
    </svg>
  );
}

/** The page around every state: the logo-only header, then the page's own main region. */
function PosterFrame({
  children,
  label,
}: {
  children: ReactNode;
  /** The state, for the e2e test and the photos. */
  label: string;
}) {
  return (
    <>
      <div className="gvp-topwrap">
        <header className="gvp-top">
          <Link href="/" className="gvp-logo" aria-label="TipMe home">
            <Wordmark className="gvp-mark" label={null} />
          </Link>
        </header>
      </div>
      <main id="main" tabIndex={-1} className="gvp" data-give-poster={label}>
        <div className="gvp-w">{children}</div>
      </main>
    </>
  );
}

/** The organisation, left on a wide screen (board orgSide). */
function OrganisationSide({
  name,
  verified,
  logoSrc,
  coverSrc,
  branch,
}: {
  name: string;
  verified: boolean;
  logoSrc: string | null;
  coverSrc: string | null;
  branch: { name: string; city: string } | null;
}) {
  return (
    <div className="gvp-side gvp-in" data-testid="giving-header">
      {coverSrc && (
        <div className="gvp-cover">
          {/* Served at its final size by the API: the optimiser has no part in it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={coverSrc} alt="" width={1200} height={400} />
        </div>
      )}
      <div className="gvp-org">
        <BusinessLogoTile name={name} src={logoSrc} className="gvp-tile" />
        <div className="gvp-org__n">
          <h1 className="gvp-org__name">{name}</h1>
          {branch && (
            <p className="gvp-org__where">
              {branch.name} · {branch.city}
            </p>
          )}
        </div>
      </div>
      {verified && (
        <p className="gvp-tag gvp-tag--ok">
          <svg
            viewBox="0 0 16 16"
            width="14"
            height="14"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M3.5 8.5l3 3 6-7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {GIVING_COPY.verified}
        </p>
      )}
    </div>
  );
}

/**
 * An organisation's page (board G2's steps, and "Not taking gifts"): the organisation, then the
 * step panel. The panel wears the organisation's Look (board Q6) for every style but Classic.
 */
export function GivePosterPage({
  page,
  look,
  logoSrc,
  coverSrc,
  qr,
}: {
  page: PublicGivingPage;
  look: ReturnType<typeof givingLook>;
  logoSrc: string | null;
  coverSrc: string | null;
  qr: boolean;
}) {
  const { organisation } = page;
  const taking = organisation.takingGifts;
  const wears = panelWearsLook(organisation.look.style);
  return (
    <PosterFrame label={taking ? 'steps' : 'closed'}>
      {/* The Look's fonts; its page-wide rules name today's main only, so they stay off here. */}
      <GivingLook look={look} />
      <div className="gvp-pub">
        {/* Not taking gifts (any reason): the board shows the organisation alone, without its
            cover or badge, and one neutral message (never why). */}
        <OrganisationSide
          name={organisation.name}
          verified={taking && organisation.verified}
          logoSrc={logoSrc}
          coverSrc={taking ? coverSrc : null}
          branch={page.branch}
        />
        <div
          className={wears ? 'gvp-panel giving-public' : 'gvp-panel'}
          {...(wears
            ? {
                'data-look': organisation.look.style,
                'data-mode': look.mode,
                style: look.tokens as CSSProperties,
              }
            : {})}
        >
          {taking ? (
            <GiveForm
              page={page}
              source={qr ? 'qr' : 'link'}
              // Task 18: the gift starts on the pretend provider (G-R21), as today's page.
              giveEnabled
            />
          ) : (
            <GivingUnavailable organisation={organisation.name} />
          )}
        </div>
        <nav className="gvp-foot" aria-label="Legal">
          <Link href="/legal/privacy">{COPY.privacy}</Link>
          <Link href="/legal/terms">{COPY.terms}</Link>
        </nav>
      </div>
    </PosterFrame>
  );
}

/** The sentence under a big word, its one phrase coloured. */
function Say({ text, phrase }: { text: string; phrase: string }) {
  const [before, hl, after] = sayParts(text, phrase);
  return (
    <p className="gvp-say gvp-in">
      {before}
      {hl && <em>{hl}</em>}
      {after}
    </p>
  );
}

/** An address with no organisation behind it (board "Unknown organisation": Lost.). */
export function GivePosterNotFound() {
  return (
    <PosterFrame label="unknown">
      <section className="gvp-hd">
        <Sticker
          kind="heart"
          className="gvp-stk"
          style={{ top: '6%', right: '4%', '--sr': '-16deg' } as CSSProperties}
        />
        <h1 className="gvp-spec gvp-in">
          <Star />
          {COPY.notFoundTitle}
        </h1>
        <div className="gvp-word gvp-in gvp-in--l" aria-hidden="true">
          Lost.
        </div>
        <Say text={COPY.notFoundHelp} phrase="TipMe link or QR code" />
        <div className="gvp-acts gvp-in">
          <Link className="gvp-pill" href="/">
            {COPY.goToTipMe}
          </Link>
        </div>
      </section>
    </PosterFrame>
  );
}

/** Today's PageRetry words. */
const RETRY_SAY =
  'We couldn’t load this page. No appreciation has been sent, so nothing is lost.';

/**
 * TipMe couldn't look the page up (board "Page couldn't load"). A plain link, so it works without
 * scripts and asks again with a full load, as today's PageRetry.
 */
export function GivePosterRetry({ href }: { href: string }) {
  return (
    <PosterFrame label="unreachable">
      <section className="gvp-hd">
        <span className="gvp-spec gvp-in" aria-hidden="true">
          <Star />
          {COPY.unreachableTitle}
        </span>
        <h1 className="gvp-hi gvp-in">{COPY.unreachableTitle}</h1>
        <Say text={RETRY_SAY} phrase="nothing is lost" />
        <div className="gvp-acts gvp-in">
          <a className="gvp-pill" href={href}>
            Try again
          </a>
        </div>
        <Link className="gvp-link gvp-in" href="/">
          Back to TipMe
        </Link>
      </section>
    </PosterFrame>
  );
}
