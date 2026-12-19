'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type CSSProperties, type ReactNode } from 'react';
import type {
  GivingOrganisationDetail,
  OrganisationSettlement,
} from '@tipme/contracts';
import { GIVING_COPY, GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
// The site's not-found content itself: the root not-found page (app/not-found.tsx) may take the
// public poster, which belongs only to an address no page has.
import { SiteNotFound as NotFound } from '@/components/site-not-found';
import {
  useGivingSettlement,
  useGivingWithdrawals,
} from '@/app/dashboard/giving/settlement/use-giving-settlement';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { formatNaira } from '@/lib/demo-amount';
import { givingHref, useGivingOrganisation } from '@/lib/giving/dashboard-api';
import {
  branchSettlementRows,
  settlementRows,
  withdrawalPartWords,
  withdrawalStatusWords,
  type SettlementRow,
} from '@/lib/giving/giving-settlement-view';
import { dateOf } from '@/lib/lagos-time';
import { nairaBig } from '@/lib/poster-business';
import {
  emphasis,
  isGivingSettlementPath,
  settlementTape,
  slipLean,
  withdrawalTag,
} from '@/lib/poster-giving-settlement';
import { Chip } from '../chip';
import { useCountUp } from '../lower/use-count-up';
import { NavIcon } from '../nav-icons';
import { PosterSheet } from '../poster-sheet';
import { PosterSticker } from '../poster-sticker';
import { Stamp } from '../stamp';
import { Tape } from '../tape';
import { PosterGivingWithdraw } from './poster-giving-withdraw';
import {
  Amount,
  HIDDEN_DIGITS,
  HiddenDigits,
  useAmountsHidden,
} from '../hidden-amount';

// The poster Settlement behind the dashboard_poster switch: the Giving board's G6 (15 Dec 2026), L3
// on the purple scene with a coin sticker (board Q12); Withdraw opens as a sheet (board Q8) on the
// theme's colours, L1. Presentation only: the organisation read is today's (useGivingOrganisation,
// as GivingMoneyPage), and every read, role check, money rule and withdrawal step is today's
// (useGivingSettlement, useGivingWithdrawals, useWithdrawSheet). Styles: the poster Giving sheet,
// under .dpg.dpgs.

const SETUP = GIVING_COPY.setup;
const COPY = GIVING_COPY.dashboard;
const S = GIVING_SETTLEMENT_COPY.settlement;
const W = GIVING_SETTLEMENT_COPY.withdrawals;

/** The board's highlighted words in today's sentences. */
const LEAD = emphasis(S.lead, 'Given less fees');
const BRANCH_LEAD = emphasis(S.branchLead, 'Payouts to the bank');

const sticker = (
  <PosterSticker
    kind="coin"
    style={{ top: '5%', right: '4%', '--sr': '-10deg' } as CSSProperties}
  />
);

/**
 * The poster Settlement. Next keeps an earlier route mounted but hidden (cacheComponents), so this
 * renders nothing on any path but its own.
 */
export function PosterGivingSettlement() {
  const path = usePathname();
  if (!isGivingSettlementPath(path)) return null;
  return <SettlementPage />;
}

function Scene({
  children,
  busy = false,
}: {
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="dp dpg dpgs" aria-busy={busy || undefined}>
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

/** A sentence with the board's highlight: the words are today's, only the emphasis is new. */
function Say({ parts }: { parts: ReturnType<typeof emphasis> }) {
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
 * read, the chip and "Settlement", then whatever the state adds.
 */
function Head({
  organisation,
  children,
}: {
  organisation?: GivingOrganisationDetail;
  children?: ReactNode;
}) {
  return (
    <section className="dpg-hd dpgs-hd" aria-labelledby="dpgs-hi">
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
      <Chip>{S.title}</Chip>
      <h1 id="dpgs-hi" className="dp-hi dpg-hi dp-rl">
        {S.title}
      </h1>
      {children}
    </section>
  );
}

/** "Given" said big (board .glbl and .gbig), counted up once it is read; the ₦ alone before. */
function Given({ minor }: { minor?: string }) {
  const counted = useCountUp(
    minor === undefined ? null : Number(BigInt(minor) / BigInt(100)),
  );
  // Sized for the final figure, so the count-up never changes the type size on its way.
  const hidden = useAmountsHidden();
  const digits =
    minor === undefined
      ? 1
      : hidden
        ? HIDDEN_DIGITS.length
        : formatNaira(minor).length - 1;
  return (
    <>
      <p className="dpgs-lbl dp-rl">{S.rows.given}</p>
      <div
        className="dpg-big dp-rl"
        data-testid="settlement-given"
        aria-busy={minor === undefined ? true : undefined}
        style={{ '--n': digits + 0.6 } as CSSProperties}
      >
        <span className="dpg-cur">₦</span>
        {minor !== undefined && hidden && <HiddenDigits />}
        {minor !== undefined && !hidden && (
          <>
            {/* Read once, whole: the count-up is for the eye. */}
            <span aria-hidden="true">{nairaBig(minor, counted)}</span>
            <span className="dp-sr">
              {formatNaira(minor).replace(/^₦/, '')}
            </span>
          </>
        )}
      </div>
    </>
  );
}

/** A failed read on the board's dark card: today's slip and Try again. */
function Failed({
  title,
  onRetry,
}: {
  title: string;
  onRetry: () => Promise<unknown>;
}) {
  return (
    <div className="dpg-ink dpgs-dark dpgs-failed">
      <LoadFailed title={title} onRetry={onRetry} />
    </div>
  );
}

/** A plain slip (board .gslip unsure): today's words and an info mark. */
function InfoSlip({ title, dark = false }: { title: string; dark?: boolean }) {
  return (
    <div className={`dpgs-slip dpgs-slip-unsure${dark ? ' dpgs-dark' : ''}`}>
      <span className="dpgs-slip-ic" aria-hidden="true">
        <NavIcon name="info" />
      </span>
      <p className="dpgs-slip-t">
        <b>{title}</b>
      </p>
    </div>
  );
}

function SettlementPage() {
  const { read, retry } = useGivingOrganisation();
  // Giving is off, or `?org=` isn't this login's: today's not-found.
  if (read.kind === 'off') return <NotFound />;
  if (read.kind === 'loading')
    return (
      <Scene busy>
        <Head>
          <Given />
        </Head>
        <div className="dpg-card dpgs-card">
          <Skeleton label={SETUP.loading} />
        </div>
      </Scene>
    );
  if (read.kind === 'failed')
    return (
      <Scene>
        <Head />
        <Failed title={SETUP.loadFailed} onRetry={retry} />
      </Scene>
    );
  return (
    <Scene>
      <Settlement organisation={read.organisation} />
    </Scene>
  );
}

function Settlement({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const {
    data,
    error,
    failedStatus,
    reload,
    mayWithdraw,
    sheet,
    setSheet,
    asked,
    onAsked,
  } = useGivingSettlement(organisation);
  // A send in flight holds the sheet open (Escape, backdrop, Close), so its request key survives.
  const [sending, setSending] = useState(false);

  if (error === 'load' && !data)
    return (
      <Head organisation={organisation}>
        {failedStatus === 403 ? (
          // A Viewer: today's refusal, said on a slip (board G6 viewer).
          <InfoSlip title={S.notAllowed} />
        ) : (
          <Failed title={S.loadFailed} onRetry={reload} />
        )}
      </Head>
    );
  if (!data)
    return (
      <>
        <Head organisation={organisation}>
          <Given />
        </Head>
        <div className="dpg-card dpgs-card" aria-busy="true">
          <Skeleton label={S.loading} />
        </div>
      </>
    );
  if (data.scope === 'branch')
    return (
      <>
        <Head organisation={organisation}>
          <Given minor={data.givenMinor} />
          <Say parts={BRANCH_LEAD} />
        </Head>
        <div className="dpgs-branch">
          <Totals rows={branchSettlementRows(data)} />
        </div>
      </>
    );
  const { totals } = data;
  return (
    <>
      <Head organisation={organisation}>
        <Given minor={totals.givenMinor} />
        <Say parts={LEAD} />
        {mayWithdraw && (
          <div className="dp-acts dp-rl">
            <button
              type="button"
              className="dp-pill dpgs-pill-k"
              aria-haspopup="dialog"
              aria-expanded={sheet}
              onClick={() => setSheet(true)}
              data-testid="giving-withdraw-open"
            >
              <NavIcon name="withdraw" />
              {S.withdraw}
            </button>
          </div>
        )}
        <div className="dp-stamps dpgs-stamps dp-rv">
          <Stamp
            label={S.rows.paidOut}
            value={<Amount minor={totals.paidOutMinor} />}
            change={{ text: S.rows.paidOutHint, tone: '' }}
          />
          <Stamp
            label={S.rows.inAccount}
            value={<Amount minor={totals.pending.inAccountMinor} />}
          />
        </div>
        {data.differences.length > 0 && (
          // role=status as today's Slip (tone waiting) has it.
          <div className="dpgs-slip dpgs-slip-waiting" role="status">
            <span className="dpgs-slip-ic" aria-hidden="true">
              <NavIcon name="clock" />
            </span>
            <p className="dpgs-slip-t">
              <b>{S.differencesTitle}</b>
              <span>{S.differences}</span>
            </p>
          </div>
        )}
      </Head>
      {/* Read again after a withdrawal is asked for, as today's list is. */}
      <Below key={asked} organisationId={organisation.id} data={data} />
      <PosterSheet
        open={sheet}
        onClose={() => setSheet(false)}
        title={GIVING_SETTLEMENT_COPY.withdraw.title}
        className="dpgs-sheet"
        testId="giving-withdraw-sheet"
        busy={sending}
      >
        {sheet && (
          <PosterGivingWithdraw
            organisationId={organisation.id}
            onClose={() => setSheet(false)}
            onAsked={onAsked}
            onBusy={setSending}
          />
        )}
      </PosterSheet>
    </>
  );
}

/** The tape, the totals and the withdrawals (board G6 below the head). */
function Below({
  organisationId,
  data,
}: {
  organisationId: string;
  data: Extract<OrganisationSettlement, { scope: 'organisation' }>;
}) {
  const { rows, next, failed, moreFailed, load, more } =
    useGivingWithdrawals(organisationId);
  const tape = settlementTape(
    rows,
    data.totals.paidOutMinor,
    W.status,
    S.rows.paidOut,
  );
  return (
    <>
      <div className="dpgs-tapegap">
        <Tape
          tone="black"
          angle={-2.2}
          items={tape.map((fact) => ({
            id: fact.id,
            content: (
              <>
                {fact.label}{' '}
                <b>
                  <Amount minor={fact.minor} />
                </b>
              </>
            ),
          }))}
        />
      </div>
      <div className="dpg-grid dpgs-grid">
        <section className="dpg-c5" aria-labelledby="dpgs-totals">
          <h2 id="dpgs-totals" className="dpg-sech dpgs-sech">
            {S.totalsTitle}.
          </h2>
          <Totals rows={settlementRows(data.totals)} />
        </section>
        <section
          className="dpg-c7"
          aria-labelledby="dpgs-withdrawals"
          data-testid="settlement-withdrawals"
        >
          <h2 id="dpgs-withdrawals" className="dpg-sech dpgs-sech">
            {W.title}.
          </h2>
          {failed && !rows ? (
            <Failed title={W.loadFailed} onRetry={load} />
          ) : !rows ? (
            <div className="dpg-card dpgs-card">
              <Skeleton label={W.title} />
            </div>
          ) : rows.length === 0 ? (
            <InfoSlip title={W.empty} dark />
          ) : (
            <ul className="dpgs-slips">
              {rows.map((row, index) => {
                const tag = withdrawalTag(row.status);
                return (
                  <li
                    key={row.groupId}
                    className="dp-paper dpgs-paper dp-rv"
                    data-status={row.status}
                    style={{ '--r': `${slipLean(index)}deg` } as CSSProperties}
                  >
                    <small>
                      <span className="dp-sr">{W.columns.reference} </span>
                      {row.reference} · {dateOf(row.createdAt)}
                    </small>
                    <b className="dpgs-a">
                      <Amount minor={row.amountMinor} />
                    </b>
                    <small>
                      {W.columns.fee} <Amount minor={row.feeMinor} />
                    </small>
                    <span className={`dpgs-tag dpgs-tag-${tag.tone}`}>
                      {tag.dot && <i aria-hidden="true" />}
                      {withdrawalStatusWords(row.status)}
                    </span>
                    {row.parts.length > 1 && (
                      <ul className="dpgs-parts">
                        {row.parts.map((part, at) => (
                          <li key={at}>
                            {W.part(String(at + 1))}{' '}
                            <Amount minor={part.amountMinor} /> ·{' '}
                            {withdrawalPartWords(part.status)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {next && (
            <div className="dpgs-more">
              {moreFailed && (
                <p role="alert" className="dpgs-morefail">
                  {W.loadFailed}
                </p>
              )}
              <button
                type="button"
                className="dp-pill dpgs-pill-k"
                onClick={() => void more()}
              >
                {W.more}
              </button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

/**
 * The totals (board .kv on the dark card): Given, then Fees and Pending as headings over their
 * lines, which the web never adds up. Each line's words and hint are today's.
 */
function Totals({ rows }: { rows: SettlementRow[] }) {
  return (
    <dl className="dpgs-kv" data-testid="settlement-totals">
      {rows.flatMap((row) => {
        const head = (
          <div
            key={row.key}
            data-row={row.key}
            className={row.minor === undefined ? 'dpgs-kv-group' : undefined}
          >
            <dt>
              {row.label}
              {row.hint && <small>{row.hint}</small>}
            </dt>
            <dd>{row.minor !== undefined && <Amount minor={row.minor} />}</dd>
          </div>
        );
        return [
          head,
          ...(row.lines ?? []).map((line) => (
            <div key={line.key} data-row={line.key}>
              <dt>
                {line.label}
                {line.hint && <small>{line.hint}</small>}
              </dt>
              <dd>
                <Amount minor={line.minor} />
              </dd>
            </div>
          )),
        ];
      })}
    </dl>
  );
}

/** For the Hide balance render tests (G2 round 2). */
export { Given as SettlementGiven };

/** For the Hide balance render tests (G2 round 2). */
export { Totals as SettlementTotals };
