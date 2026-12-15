'use client';
import Link from 'next/link';
import { useEffect, useRef, type ReactNode } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useDarkReadyPage } from '@/app/dashboard/dark-ready';
import type { useJoinInvitation } from '@/app/dashboard/giving/use-join-invitation';
import { usePageScene } from '@/app/dashboard/page-scene';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { noneSay } from '@/lib/poster-giving-states';
import { Chip } from '../chip';
import { PosterLost } from '../lost/poster-lost';
import { NavIcon } from '../nav-icons';

// The poster Giving home's empty, error and join states (the Giving board's G22, 15 Dec 2026): the
// giant "Give." on the ink when nobody's organisation is here; the calm base scene (light and dark)
// for the join slip, an organisation that didn't load, and the dashboard's shared 404 ("Lost."),
// so Giving stays hidden when it's off. Presentation only: the reads, the invitation's Accept and
// Decline, and Try again are today's (useGivingPage, useJoinInvitation). Styles: .dpgstate.

const SETUP = GIVING_COPY.setup;

export type JoinHandle = ReturnType<typeof useJoinInvitation>;

/** The frame wears the base scene (light or dark) while a base state is up. */
function OnBase({ children }: { children: ReactNode }) {
  usePageScene(null);
  useDarkReadyPage();
  return <>{children}</>;
}

/** Giving off, a failed roles read, or another login's `?org=`: the dashboard's own 404. */
export function GivingLost() {
  return (
    <OnBase>
      <PosterLost />
    </OnBase>
  );
}

/** The roles still reading (board G22 loading, on the ink): "Total given" and the ₦ alone. */
export function GivingRolesLoading({ head }: { head: ReactNode }) {
  return (
    <section className="dpg-hd dpgstate-hd" aria-labelledby="dpg-hi">
      <Chip>{SETUP.navLabel}</Chip>
      <h1 id="dpg-hi" className="dp-hi dpg-hi dp-rl">
        {head}
      </h1>
      <div className="dpg-big dp-rl" aria-hidden="true">
        <span className="dpg-cur">₦</span>
      </div>
      <p className="dp-sr" role="status">
        {SETUP.loading}
      </p>
    </section>
  );
}

/** Nobody's organisation (board G22 "none", on the ink): today's words, the giant "Give.". */
export function GivingNone() {
  const say = noneSay(SETUP.noneBody);
  return (
    <section className="dpg-hd dpgstate-hd" aria-labelledby="dpg-hi">
      <Chip>{SETUP.navLabel}</Chip>
      <h1 id="dpg-hi" className="dp-hi dpg-hi dp-rl">
        {SETUP.noneTitle}
      </h1>
      <div
        className="dpgstate-word dp-rl"
        aria-hidden="true"
        data-testid="giving-word"
      >
        Give.
      </div>
      <p className="dp-say dpg-say dp-rl">
        {say.before}
        {say.em && <em>{say.em}</em>}
        {say.after}
      </p>
      <div className="dp-acts dp-rl">
        <Link className="dp-pill dpg-pill-p" href="/dashboard/giving/register">
          {SETUP.hatAdd}
        </Link>
      </div>
    </section>
  );
}

/**
 * The invitation slip (board G22 join): today's words, Accept and Decline while the link is open,
 * and the line that says how the answer went (kept under the slip once answered, as the board).
 */
export function JoinSlip({ join }: { join: JoinHandle }) {
  const { code, busy, line, answer } = join;
  if (!code && !line.text) return null;
  return (
    <div className="dpgstate-join" data-testid="giving-join">
      <div className="dpgstate-slip dpgstate-waiting">
        <span className="dpgstate-slip-ic" aria-hidden="true">
          <NavIcon name="clock" />
        </span>
        <div className="dpgstate-sliptxt">
          <b>{SETUP.join.title}</b>
          <span>{SETUP.join.body}</span>
          {code && (
            <div className="dpgstate-btns">
              <button
                type="button"
                className="dp-pill dpgstate-pill-p dpgstate-sm"
                disabled={busy}
                aria-busy={busy || undefined}
                onClick={() => void answer(true)}
              >
                {SETUP.join.accept}
              </button>
              <button
                type="button"
                className="dp-pill dpgstate-pill-ghost dpgstate-sm"
                disabled={busy}
                onClick={() => void answer(false)}
              >
                {SETUP.join.decline}
              </button>
            </div>
          )}
        </div>
      </div>
      <p
        className={`dpgstate-line${line.tone === 'error' ? ' dpgstate-bad' : line.text === SETUP.join.accepted ? ' dpgstate-ok' : ''}`}
        role={line.tone === 'error' ? 'alert' : 'status'}
      >
        {line.text}
      </p>
    </div>
  );
}

/** Nobody's organisation yet, and an invitation to answer (board G22 join, base scene). */
export function GivingJoinPage({ join }: { join: JoinHandle }) {
  return (
    <OnBase>
      <div className="dp dpg dpgstate dpgstate-base">
        <section className="dpg-hd dpgstate-hd" aria-labelledby="dpgstate-hi">
          <h1 id="dpgstate-hi" className="dp-sr">
            {SETUP.navLabel}
          </h1>
          <Chip>{SETUP.navLabel}</Chip>
          <JoinSlip join={join} />
        </section>
      </div>
    </OnBase>
  );
}

/**
 * The chosen organisation didn't load (board G22 failed and still, base scene): back to Giving,
 * then today's failed read, drawn as the board's slip, whose Try again asks again in place. The
 * slip says "Still not loading" once a retry has failed too.
 */
export function GivingOrgFailed({
  name,
  retry,
  answered,
  top,
}: {
  name: string;
  /** Today's Try again (useGivingPage's retry). */
  retry: () => void;
  /** Changes each time the organisation's read answers, so a retry can settle. */
  answered: unknown;
  /** The join slip and the picker, kept above as on every state. */
  top: ReactNode;
}) {
  // LoadFailed waits for the read to answer before it says how it went.
  const settle = useRef<(() => void) | null>(null);
  useEffect(() => {
    settle.current?.();
    settle.current = null;
  }, [answered]);
  const onRetry = () =>
    new Promise<void>((resolve) => {
      settle.current = resolve;
      retry();
    });
  return (
    <OnBase>
      <div className="dp dpg dpgstate dpgstate-base">
        {top}
        <section className="dpg-hd dpgstate-hd" aria-labelledby="dpgstate-hi">
          {/* A fresh read of Giving (the first organisation), so a plain link, not a soft one. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="dpgstate-back" href="/dashboard/giving">
            <BackIcon />
            Back to Giving
          </a>
          <Chip>{SETUP.navLabel}</Chip>
          <h1 id="dpgstate-hi" className="dp-sr">
            {name}
          </h1>
          <div className="dpgstate-failed">
            <span className="dpgstate-failed-ic" aria-hidden="true">
              <WarnIcon />
            </span>
            <LoadFailed title={SETUP.loadFailed} onRetry={onRetry} />
          </div>
        </section>
      </div>
    </OnBase>
  );
}

/** The board's warning mark (GI.warn), beside a failed read. */
function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  );
}

/** The board's back arrow (I.back). */
function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}
