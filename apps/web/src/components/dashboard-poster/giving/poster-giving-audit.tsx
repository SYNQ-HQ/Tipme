'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
// The site's not-found content itself: the root not-found page (app/not-found.tsx) may take the
// public poster, which belongs only to an address no page has.
import { SiteNotFound as NotFound } from '@/components/site-not-found';
import {
  useGivingAudit,
  who,
} from '@/app/dashboard/giving/audit/use-giving-audit';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { givingHref, useGivingOrganisation } from '@/lib/giving/dashboard-api';
import { dateTimeOf } from '@/lib/lagos-time';
import { auditSay, isGivingAuditPath } from '@/lib/poster-giving-audit';
import { Chip } from '../chip';
import { NavIcon } from '../nav-icons';

// The poster Audit log behind the dashboard_poster switch: the Giving board's G9 (15 Dec 2026), L0
// dense, a quiet list on the calm base scene in light and dark. Presentation only: the organisation
// read is today's (useGivingOrganisation, as GivingMoneyPage), and every row and later page is
// today's hook (useGivingAudit). Styles: the poster Giving sheets, Transactions' head, slip and
// pills (.dpgt, the base) and the list under .dpg.dpga.

const SETUP = GIVING_COPY.setup;
const COPY = GIVING_COPY.dashboard;
const A = COPY.audit;
const say = auditSay(A.lead);

/**
 * The poster Audit log. Next keeps an earlier route mounted but hidden (cacheComponents), so this
 * renders nothing on any path but its own.
 */
export function PosterGivingAudit() {
  const path = usePathname();
  if (!isGivingAuditPath(path)) return null;
  return <AuditPage />;
}

function Scene({
  children,
  busy = false,
}: {
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="dp dpg dpgt dpga" aria-busy={busy || undefined}>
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

/**
 * The small poster head (board .ghd with back): the way back and the organisation once it is read,
 * the chip, "Audit log" and today's lead said big.
 */
function Head({ organisation }: { organisation?: GivingOrganisationDetail }) {
  return (
    <section className="dpg-hd dpgt-hd" aria-labelledby="dpga-hi">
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
      <Chip>{SETUP.navLabel}</Chip>
      <h1 id="dpga-hi" className="dp-hi dpg-hi dp-rl">
        {A.title}
      </h1>
      <p className="dp-say dpg-say dp-rl">
        {say.before}
        {say.em && <em>{say.em}</em>}
        {say.after}
      </p>
    </section>
  );
}

function AuditPage() {
  const { read, retry } = useGivingOrganisation();
  // Giving is off, or `?org=` isn't this login's: today's not-found.
  if (read.kind === 'off') return <NotFound />;
  if (read.kind === 'loading')
    return (
      <Scene busy>
        <Head />
        <div className="dpg-card">
          <Skeleton label={SETUP.loading} />
        </div>
      </Scene>
    );
  if (read.kind === 'failed')
    return (
      <Scene>
        <Head />
        <div className="dpgt-failed">
          <LoadFailed title={SETUP.loadFailed} onRetry={retry} />
        </div>
      </Scene>
    );
  const { organisation } = read;
  return (
    <Scene>
      <Head organisation={organisation} />
      <Audit organisation={organisation} />
    </Scene>
  );
}

function Audit({ organisation }: { organisation: GivingOrganisationDetail }) {
  const { data, error, reload, rows, next, moreFailed, showMore } =
    useGivingAudit(organisation);
  return (
    <>
      <div className="dpga-list">
        {error === 'load' && !data ? (
          <div className="dpgt-failed">
            <LoadFailed title={COPY.loadFailed} onRetry={reload} />
          </div>
        ) : !rows ? (
          <div className="dpg-card">
            <Skeleton label={COPY.loading} />
          </div>
        ) : rows.length === 0 ? (
          <div className="dpg-slip dpgt-slip">
            <span className="dpg-slip-ic" aria-hidden="true">
              <NavIcon name="info" />
            </span>
            <h2 className="dpgt-sliptitle">{A.empty}</h2>
          </div>
        ) : (
          <div className="dpg-card dp-rv">
            <ol className="dpga-rows">
              {rows.map((row) => (
                <li key={row.id}>
                  <strong>{A.actions[row.action]}</strong>
                  <span>
                    {who(row)} ·{' '}
                    <time dateTime={row.at}>{dateTimeOf(row.at)}</time>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
      {next && (
        <div className="dpgt-more">
          {moreFailed && (
            <p role="alert" className="dpgt-status dpgt-bad">
              {A.moreFailed}
            </p>
          )}
          <button
            type="button"
            className="dp-pill dpgt-pill-ghost"
            onClick={() => void showMore()}
          >
            {A.more}
          </button>
        </div>
      )}
    </>
  );
}
