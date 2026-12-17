'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { CSSProperties, ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
// The site's not-found content itself: the root not-found page (app/not-found.tsx) may take the
// public poster, which belongs only to an address no page has.
import { SiteNotFound as NotFound } from '@/components/site-not-found';
import {
  FORMATS,
  KINDS,
  useGivingReports,
} from '@/app/dashboard/giving/reports/use-giving-reports';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { givingHref, useGivingOrganisation } from '@/lib/giving/dashboard-api';
import { dateOf } from '@/lib/lagos-time';
import { isGivingReportsPath, sayParts } from '@/lib/poster-giving-reports';
import { Chip } from '../chip';
import { PosterSticker } from '../poster-sticker';

// The poster Reports behind the dashboard_poster switch: the Giving board's G5 (15 Dec 2026), L3 on
// the purple scene (the same in light and dark, board Q1), with a coin sticker (Q12). Presentation
// only: the organisation read is today's (useGivingOrganisation, as GivingMoneyPage), and every
// period rule, role check and download is today's hook (useGivingReports). The files' contents are
// not redesigned. Styles: the poster Giving sheet, under .dpg.dpgr.

const SETUP = GIVING_COPY.setup;
const COPY = GIVING_COPY.dashboard;
const R = COPY.reports;

/** The board's highlighted words in today's sentences (G5's say). */
const LEAD = sayParts(R.lead, 'Confirmed gifts only.');
const BRANCH_LEAD = sayParts(R.branchLead, 'the branch you look after');
const PRO_ONLY = sayParts(R.proOnly, 'Giving Pro');
const NO_ROLE = sayParts(R.noRole, '');

const sticker = (
  <PosterSticker
    kind="coin"
    style={{ top: '6%', right: '4%', '--sr': '12deg' } as CSSProperties}
  />
);

/**
 * The poster Reports. Next keeps an earlier route mounted but hidden (cacheComponents), so this
 * renders nothing on any path but its own.
 */
export function PosterGivingReports() {
  const path = usePathname();
  if (!isGivingReportsPath(path)) return null;
  return <ReportsPage />;
}

function Scene({
  children,
  busy = false,
}: {
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="dp dpg dpgr" aria-busy={busy || undefined}>
      {children}
    </div>
  );
}

/** The board's back arrow (reference I('back')). */
function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

/** The board's lock (reference I('lock')), on a Free paper's Pro badge. */
function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

/** A sentence with the board's highlight: the words are today's, only the emphasis is new. */
function Say({ parts }: { parts: ReturnType<typeof sayParts> }) {
  return (
    <p className="dp-say dpg-say dp-rl">
      {parts.before}
      {parts.em && <em>{parts.em}</em>}
      {parts.after}
    </p>
  );
}

/**
 * The poster head (board .ghd with back): the coin, the way back and the organisation once it is
 * read, the chip and "Reports", then whatever the state adds (the period said big, the sentence,
 * the period's controls, See Giving Pro).
 */
function Head({
  organisation,
  children,
}: {
  organisation?: GivingOrganisationDetail;
  children?: ReactNode;
}) {
  return (
    <section className="dpg-hd dpgr-hd" aria-labelledby="dpgr-hi">
      {sticker}
      {organisation && (
        <>
          <Link
            className="dpgt-back dp-rl"
            href={givingHref.home(organisation.id)}
          >
            <BackIcon />
            {COPY.back}
          </Link>
          <p className="dpgt-org dp-rl">{organisation.name}</p>
        </>
      )}
      <Chip>{R.title}</Chip>
      <h1 id="dpgr-hi" className="dp-hi dpg-hi dp-rl">
        {R.title}
      </h1>
      {children}
    </section>
  );
}

function ReportsPage() {
  const { read, retry } = useGivingOrganisation();
  // Giving is off, or `?org=` isn't this login's: today's not-found.
  if (read.kind === 'off') return <NotFound />;
  if (read.kind === 'loading')
    return (
      <Scene busy>
        <Head />
        <div className="dpg-card dpg-ink dpgr-dark">
          <Skeleton label={SETUP.loading} />
        </div>
      </Scene>
    );
  if (read.kind === 'failed')
    return (
      <Scene>
        <Head />
        <div className="dpg-ink dpgr-dark dpgr-failed">
          <LoadFailed title={SETUP.loadFailed} onRetry={retry} />
        </div>
      </Scene>
    );
  return (
    <Scene>
      <Reports organisation={read.organisation} />
    </Scene>
  );
}

function Reports({ organisation }: { organisation: GivingOrganisationDetail }) {
  const {
    id,
    today,
    kind,
    choose,
    draft,
    setDraft,
    tooLong,
    status,
    period,
    pro,
    allowed,
    branchAdmin,
    kinds,
    branchesOffLine,
    showCustom,
    download,
  } = useGivingReports(organisation);
  // The chosen period, said big: today's period line, word for word.
  const words = `${dateOf(`${period.from}T12:00:00Z`)} – ${dateOf(`${period.to}T12:00:00Z`)}`;
  const locked = allowed && !pro;
  const say = !allowed
    ? NO_ROLE
    : !pro
      ? PRO_ONLY
      : branchAdmin
        ? BRANCH_LEAD
        : LEAD;

  return (
    <>
      <Head organisation={organisation}>
        {allowed && (
          <p
            className="dpgr-word dp-rl"
            aria-live="polite"
            style={{ '--n': words.length } as CSSProperties}
          >
            {words}
          </p>
        )}
        <Say parts={say} />
        {allowed && pro && (
          <div className="dpgr-period dp-rl">
            <div className="dpg-seg" role="group" aria-label={COPY.period}>
              {KINDS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={kind === option}
                  onClick={() => choose(option)}
                >
                  {COPY.periods[option]}
                </button>
              ))}
            </div>
            {kind === 'custom' && (
              <form
                className="dpg-ink dpgr-dark dpgr-custom"
                onSubmit={showCustom}
              >
                <div className="tm-field">
                  <label htmlFor={`${id}-from`}>{COPY.from}</label>
                  <input
                    id={`${id}-from`}
                    className="tm-input"
                    type="date"
                    value={draft.from}
                    max={today}
                    onChange={(event) =>
                      setDraft({ ...draft, from: event.target.value })
                    }
                  />
                </div>
                <div className="tm-field">
                  <label htmlFor={`${id}-to`}>{COPY.to}</label>
                  <input
                    id={`${id}-to`}
                    className="tm-input"
                    type="date"
                    value={draft.to}
                    max={today}
                    onChange={(event) =>
                      setDraft({ ...draft, to: event.target.value })
                    }
                  />
                </div>
                <div className="dpgr-full">
                  <button
                    type="submit"
                    className="dp-pill dpg-pill-ghost dpgr-sm"
                  >
                    {COPY.show}
                  </button>
                </div>
                {tooLong && (
                  <p className="dpg-err dpgr-full" role="alert">
                    {R.tooLong}
                  </p>
                )}
              </form>
            )}
          </div>
        )}
        {locked && organisation.role === 'owner' && (
          <div className="dp-acts dp-rl">
            <Link
              className="dp-pill dp-pill-white"
              href={`${givingHref.home(organisation.id)}#plan`}
            >
              {R.proLink}
            </Link>
          </div>
        )}
      </Head>
      {allowed && (
        <>
          {pro && (
            <div className="dpgr-statuscard">
              <p role="status" className="dpgr-status">
                {status}
              </p>
            </div>
          )}
          <ul className={`dpgr-docs${locked ? ' dpgr-lock' : ''}`}>
            {kinds.map((report, index) => (
              <li
                key={report}
                className="dp-paper dpgr-doc dp-rv"
                style={{ '--d': `${index * 0.06}s` } as CSSProperties}
              >
                <div className="dpgr-doctitle">
                  <h2>{R.kinds[report].title}</h2>
                  {locked && (
                    <span className="dpgr-pro">
                      <LockIcon />
                      Pro
                    </span>
                  )}
                </div>
                <p>{R.kinds[report].hint}</p>
                <div className="dpgr-btns">
                  {FORMATS.map(({ format, label }) => (
                    <button
                      key={format}
                      type="button"
                      className={`dp-pill dpgr-sm dpgr-${format}`}
                      aria-label={R.downloadLabel(label, R.kinds[report].title)}
                      disabled={locked}
                      onClick={() => void download(report, format)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {pro && branchesOffLine && (
            <p className="dpgr-branches dp-rv">{R.branchesOff}</p>
          )}
        </>
      )}
    </>
  );
}
