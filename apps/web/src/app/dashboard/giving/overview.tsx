'use client';
import Link from 'next/link';
import { useId, useState, type FormEvent } from 'react';
import type {
  GiftRow,
  GivingOrganisationDetail,
  GivingOverview,
  GivingPaidOut,
} from '@tipme/contracts';
import { GIVING_COPY, GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import {
  GIVING_FREE_RANGE_DAYS,
  branchesInForce,
  givingMay,
} from '@tipme/domain';
import { Button, Skeleton, StateLine } from '@tipme/ui';
import { BarChart, type Bar } from '@/components/dashboard/bar-chart';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { usePanel } from '@/components/dashboard/use-panel';
import { GivingRing } from '@/components/giving/giving-ring';
import { Money } from '@/components/money';
import { formatNaira } from '@/lib/demo-amount';
import { givingHref, overviewPath } from '@/lib/giving/dashboard-api';
import {
  paidOutPath,
  settlementHref,
} from '@/lib/giving/giving-settlement-api';
import { readsOrganisationMoney } from '@/lib/giving/giving-settlement-view';
import {
  lagosToday,
  periodDays,
  periodRange,
  type PeriodKind,
} from '@/lib/giving/dashboard-period';
import { dateOf, dateTimeOf } from '@/lib/lagos-time';

const COPY = GIVING_COPY.dashboard;
export const KINDS = ['week', 'month', 'quarter', 'custom'] as const;

/** A period's days as bars; past two months, weeks instead, so the bars stay readable. */
export function trendBars(trend: GivingOverview['trend']): Bar[] {
  const groups: { key: string; days: typeof trend }[] = [];
  const weekly = trend.length > 62;
  for (const [index, day] of trend.entries()) {
    if (!weekly || index % 7 === 0) groups.push({ key: day.day, days: [] });
    groups[groups.length - 1]?.days.push(day);
  }
  const every = Math.max(1, Math.ceil(groups.length / 8));
  return groups.map((group, index) => {
    let total = BigInt(0);
    for (const day of group.days) total += BigInt(day.totalMinor);
    const first = group.days[0]?.day ?? group.key;
    const last = group.days[group.days.length - 1]?.day ?? first;
    const name =
      first === last
        ? dateOf(`${first}T12:00:00Z`)
        : `${dateOf(`${first}T12:00:00Z`)} – ${dateOf(`${last}T12:00:00Z`)}`;
    return {
      key: group.key,
      label: index % every === 0 ? dateOf(`${first}T12:00:00Z`) : '',
      name,
      value: Number(total),
      text: formatNaira(total),
    };
  });
}

export function RecentGifts({
  organisationId,
  rows,
}: {
  organisationId: string;
  rows: GiftRow[];
}) {
  if (rows.length === 0) return <p className="tm-hint">{COPY.recentEmpty}</p>;
  return (
    <ul className="giving-recent">
      {rows.map((gift) => (
        <li key={gift.id}>
          <Link
            href={givingHref.gift(organisationId, gift.id)}
            className="giving-recent__row"
          >
            <span className="giving-recent__what">
              <strong>{gift.category}</strong>
              <small>
                {gift.giver === 'Guest' ? COPY.guest : gift.giver} ·{' '}
                {dateTimeOf(gift.createdAt)}
                {gift.branch ? ` · ${gift.branch}` : ''}
              </small>
            </span>
            <Money minor={gift.amountMinor} className="giving-recent__amount" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * The Giving view's period and its read, shared by today's overview and the poster Giving home
 * (moved out of GivingOverviewSection unchanged): the period kinds, the custom range and its 92-day
 * Free check, and the overview read for the period.
 */
export function useGivingOverview(organisation: GivingOrganisationDetail) {
  const [today] = useState(() => lagosToday());
  const [kind, setKind] = useState<PeriodKind>('month');
  const [custom, setCustom] = useState(() => periodRange('month', today));
  const [draft, setDraft] = useState(custom);
  const [tooLong, setTooLong] = useState(false);
  const period = kind === 'custom' ? custom : periodRange(kind, today);
  const { data, error, reload, failedStatus } = usePanel<GivingOverview>(
    overviewPath(organisation.id, period),
  );
  const pro = organisation.plan === 'pro';
  const showCustom = (event: FormEvent) => {
    event.preventDefault();
    const days = periodDays(draft.from, draft.to);
    if (days === 0) return;
    if (!pro && days > GIVING_FREE_RANGE_DAYS) {
      setTooLong(true);
      return;
    }
    setTooLong(false);
    setCustom(draft);
  };
  const longRefused = failedStatus === 409 || tooLong;
  const choose = (option: PeriodKind) => {
    setTooLong(false);
    setKind(option);
  };
  return {
    today,
    kind,
    choose,
    draft,
    setDraft,
    period,
    data,
    error,
    reload,
    showCustom,
    longRefused,
    /** The API refused the period (409): there is no data for it to show. */
    refused: failedStatus === 409,
  };
}

/**
 * The Giving view (spec §6.5): cards, then the trend, then the breakdowns, then recent gifts.
 * Confirmed gifts only. The Paid out card (slice 3b) is read apart and never mixes with these
 * totals; it links to the Settlement view.
 */
export function GivingOverviewSection({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const id = useId();
  const {
    today,
    kind,
    choose,
    draft,
    setDraft,
    period,
    data,
    error,
    reload,
    showCustom,
    longRefused,
  } = useGivingOverview(organisation);

  return (
    <section
      id="overview"
      aria-labelledby="overview-title"
      className="business-section giving-section giving-overview"
    >
      <h2 id="overview-title">{COPY.overviewTitle}</h2>
      <div className="giving-period">
        <div className="filter-row" role="group" aria-label={COPY.period}>
          {KINDS.map((option) => (
            <Button
              key={option}
              variant={kind === option ? 'primary' : 'secondary'}
              aria-pressed={kind === option}
              onClick={() => choose(option)}
            >
              {COPY.periods[option]}
            </Button>
          ))}
        </div>
        {kind === 'custom' && (
          <form className="giving-period__custom" onSubmit={showCustom}>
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
            <Button type="submit" variant="secondary">
              {COPY.show}
            </Button>
          </form>
        )}
        <p className="tm-hint giving-period__line" aria-live="polite">
          {dateOf(`${period.from}T12:00:00Z`)} –{' '}
          {dateOf(`${period.to}T12:00:00Z`)}
        </p>
      </div>
      {longRefused ? (
        <StateLine tone="error">{COPY.longRange}</StateLine>
      ) : error === 'load' && !data ? (
        <LoadFailed title={COPY.loadFailed} onRetry={reload} />
      ) : !data ? (
        <Skeleton label={COPY.loading} />
      ) : (
        <OverviewBody organisation={organisation} data={data} period={period} />
      )}
      <nav className="giving-quick" aria-label={COPY.quickTitle}>
        <Link href={givingHref.transactions(organisation.id)}>
          {COPY.quick.transactions}
        </Link>
        {givingMay(organisation.role, 'view_all') && (
          <Link href={givingHref.audit(organisation.id)}>
            {COPY.quick.audit}
          </Link>
        )}
        {/* A branch admin's reports are their own branch's (Task 15). */}
        {givingMay(organisation.role, 'reports', { ownBranch: true }) && (
          <Link href={givingHref.reports(organisation.id)}>
            {COPY.quick.reports}
          </Link>
        )}
        {(givingMay(organisation.role, 'manage_org_categories') ||
          organisation.role === 'branch_admin') && (
          <>
            <a href="#categories">{COPY.quick.categories}</a>
            <a href="#codes">{COPY.quick.codes}</a>
          </>
        )}
        {givingMay(organisation.role, 'manage_branches_admins') &&
          branchesInForce(organisation) && (
            <a href="#branches">{COPY.quick.branches}</a>
          )}
      </nav>
    </section>
  );
}

/**
 * Paid out in the period (slice 3b): money paid to the organisation's bank, by its paid time. For
 * the owner, HQ admins and Finance only, apart from the gift totals, with a link to Settlement.
 */
function PaidOutCard({
  organisationId,
  period,
}: {
  organisationId: string;
  period: { from: string; to: string };
}) {
  const P = GIVING_SETTLEMENT_COPY.paidOut;
  const { data, error, reload } = usePanel<GivingPaidOut>(
    paidOutPath(organisationId, period),
  );
  return (
    <div className="giving-panel giving-paid-out" data-testid="giving-paid-out">
      <h3>{P.title}</h3>
      {error === 'load' && !data ? (
        <LoadFailed title={P.loadFailed} onRetry={reload} />
      ) : !data ? (
        <Skeleton label={P.loading} />
      ) : (
        <p className="giving-paid-out__figure">
          <strong>
            <Money minor={data.paidOutMinor} />
          </strong>
        </p>
      )}
      <p className="tm-hint">{P.hint}</p>
      <p className="giving-paid-out__link">
        <Link href={settlementHref(organisationId)}>{P.link}</Link>
      </p>
    </div>
  );
}

function OverviewBody({
  organisation,
  data,
  period,
}: {
  organisation: GivingOrganisationDetail;
  data: GivingOverview;
  period: { from: string; to: string };
}) {
  const tally = (t: { count: number; totalMinor: string }) =>
    COPY.tally(formatNaira(t.totalMinor), t.count);
  return (
    <>
      <ul className="giving-cards" data-testid="giving-cards">
        <li>
          <span>{COPY.cards.total}</span>
          <strong>
            <Money minor={data.totalMinor} />
          </strong>
        </li>
        <li>
          <span>{COPY.cards.count}</span>
          <strong className="money">{data.count}</strong>
        </li>
        <li>
          <span>{COPY.cards.average}</span>
          <strong>
            <Money minor={data.averageMinor} />
          </strong>
        </li>
      </ul>
      <p className="tm-hint">
        {data.count === 0 ? COPY.noGifts : COPY.countsOnly}
      </p>
      {readsOrganisationMoney(organisation.role) && (
        <PaidOutCard organisationId={organisation.id} period={period} />
      )}
      {data.count > 0 && (
        <>
          <div className="giving-panel">
            <h3>{COPY.trendTitle}</h3>
            <BarChart
              bars={trendBars(data.trend)}
              caption={COPY.trendCaption}
              latest
            />
          </div>
          <div className="giving-panel">
            <h3>{COPY.categoryTitle}</h3>
            <GivingRing
              rows={data.byCategory.map((row) => ({
                key: row.categoryId,
                name: row.name,
                totalMinor: row.totalMinor,
                count: row.count,
              }))}
            />
          </div>
          {data.byBranch && data.byBranch.length > 0 && (
            <div className="giving-panel">
              <h3>{COPY.branchTitle}</h3>
              <BarChart
                caption={COPY.branchCaption}
                highlight={data.byBranch[0]?.branchId}
                bars={data.byBranch.map((row) => ({
                  key: row.branchId,
                  label: row.name,
                  name: row.name,
                  value: Number(row.totalMinor),
                  text: COPY.tally(formatNaira(row.totalMinor), row.count),
                }))}
              />
            </div>
          )}
          <div className="giving-panel">
            <h3>{COPY.howTitle}</h3>
            <dl className="giving-how">
              <div>
                <dt>{COPY.sources.qr}</dt>
                <dd className="money">{tally(data.bySource.qr)}</dd>
              </div>
              <div>
                <dt>{COPY.sources.link}</dt>
                <dd className="money">{tally(data.bySource.link)}</dd>
              </div>
              {data.byMethod && (
                <>
                  <div>
                    <dt>{COPY.methods.card}</dt>
                    <dd className="money">{tally(data.byMethod.card)}</dd>
                  </div>
                  <div>
                    <dt>{COPY.methods.bank_transfer}</dt>
                    <dd className="money">
                      {tally(data.byMethod.bank_transfer)}
                    </dd>
                  </div>
                </>
              )}
            </dl>
            {!data.byMethod && organisation.plan === 'free' && (
              <p className="tm-hint">{COPY.methodsPro}</p>
            )}
          </div>
        </>
      )}
      <div className="giving-panel">
        <h3>{COPY.recentTitle}</h3>
        <RecentGifts organisationId={organisation.id} rows={data.recent} />
      </div>
    </>
  );
}
