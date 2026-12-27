'use client';
import { useId } from 'react';
import type { GiftTally, GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_FREE_RANGE_DAYS } from '@tipme/domain';
import { useGivingOverview } from '@/app/dashboard/giving/overview';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import type { PeriodKind } from '@/lib/giving/dashboard-period';
import { givingPartsFor } from '@/lib/redesign-giving';
import {
  chartWords,
  giftCount,
  givenBars,
  givenRange,
  periodWords,
  shareRows,
} from '@/lib/redesign-giving-given';
import { Chart } from './chart';
import { Bone, LoadFailedCard, Money } from './parts';

const KINDS: readonly [PeriodKind, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['quarter', '3 months'],
  ['custom', 'Dates'],
];

/** What was given (batch 9, approved 27 Dec 2026): how much, then what for, where and how. */
export function GivingGiven({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const overview = useGivingOverview(organisation, givenRange);
  const { today, kind, choose, period, data, error, reload, longRefused } =
    overview;
  return (
    <div className="dr-given">
      <div className="dr-seg dr-seg--ground" role="group" aria-label="How long">
        {KINDS.map(([option, words]) => (
          <button
            key={option}
            type="button"
            aria-pressed={kind === option}
            onClick={() => choose(option)}
          >
            {words}
          </button>
        ))}
      </div>
      {kind === 'custom' && (
        <Dates
          overview={overview}
          seesPlan={givingPartsFor(organisation.role).some(
            ({ id }) => id === 'plan',
          )}
        />
      )}
      {longRefused ? null : data ? (
        <Figures
          organisation={organisation}
          data={data}
          kind={kind}
          when={periodWords(kind, period, today)}
        />
      ) : error === 'load' ? (
        <LoadFailedCard onRetry={reload} />
      ) : (
        <section className="dr-card dr-bones" role="status">
          <span className="sr-only">Loading what was given</span>
          <Bone height={28} width="40%" />
          <Bone height={54} width="70%" />
          <Bone height={118} />
        </section>
      )}
    </div>
  );
}

type Overview = ReturnType<typeof useGivingOverview>;

function Dates({
  overview: { today, draft, setDraft, showCustom, longRefused },
  seesPlan,
}: {
  overview: Overview;
  seesPlan: boolean;
}) {
  const id = useId();
  const field = (name: 'from' | 'to', label: string) => (
    <p>
      <label className="dr-field" htmlFor={`${id}-${name}`}>
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        className="dr-input"
        type="date"
        required
        max={today}
        min={name === 'to' ? draft.from : undefined}
        value={draft[name]}
        onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
      />
    </p>
  );
  return (
    <form className="dr-panel dr-given__dates" onSubmit={showCustom}>
      {field('from', 'From')}
      {field('to', 'To')}
      <button type="submit" className="dr-btn dr-btn--purple">
        Show
      </button>
      {longRefused && (
        <p className="dr-problem" role="alert">
          Giving Free shows up to {GIVING_FREE_RANGE_DAYS} days at a time.
          Choose closer dates
          {seesPlan ? (
            <>
              , or <a href="#plan">see the plan</a>.
            </>
          ) : (
            '.'
          )}
        </p>
      )}
    </form>
  );
}

function Figures({
  organisation,
  data,
  kind,
  when,
}: {
  organisation: GivingOrganisationDetail;
  data: NonNullable<Overview['data']>;
  kind: PeriodKind;
  when: string;
}) {
  const hidden = useAmountsHidden();
  if (data.count === 0)
    return (
      <section className="dr-card">
        <p className="dr-quiet">Given {when}</p>
        <p className="dr-biz__big">
          <Money minor="0" />
        </p>
        <p className="dr-quiet">
          No gifts {kind === 'custom' ? 'on those dates' : when}.
        </p>
      </section>
    );
  const bars = givenBars(data.trend, kind);
  return (
    <>
      <section className="dr-card">
        <p className="dr-quiet">Given {when}</p>
        <p className="dr-biz__big">
          <Money minor={data.totalMinor} />
        </p>
        <p className="dr-quiet">
          {giftCount(data.count)}, <Money minor={data.averageMinor} /> each on
          average
        </p>
        <div
          className="dr-given__bars"
          data-many={bars.length > 10 || undefined}
        >
          <Chart
            bars={bars}
            words={chartWords(data.trend, when, hidden)}
            flat={hidden}
          />
        </div>
      </section>
      <div
        className="dr-given__pair"
        data-two={(data.byBranch?.length ?? 0) > 0 || undefined}
      >
        <Shares
          title="What it was for"
          rows={data.byCategory.map((row) => ({ ...row, id: row.categoryId }))}
        />
        {data.byBranch && data.byBranch.length > 0 && (
          <Shares
            title="Where"
            rows={data.byBranch.map((row) => ({ ...row, id: row.branchId }))}
          />
        )}
      </div>
      <section className="dr-card">
        <div className="dr-card__top">
          <h2>How people gave</h2>
        </div>
        <dl className="dr-given__how">
          <Tally name="QR code" tally={data.bySource.qr} />
          <Tally name="Your link" tally={data.bySource.link} />
          {data.byMethod && (
            <>
              <Tally name="Card" tally={data.byMethod.card} />
              <Tally name="Bank transfer" tally={data.byMethod.bank_transfer} />
            </>
          )}
        </dl>
        {!data.byMethod && organisation.plan === 'free' && (
          <p className="dr-quiet">
            Giving Pro also shows card and bank transfer.
          </p>
        )}
      </section>
    </>
  );
}

function Shares({
  title,
  rows,
}: {
  title: string;
  rows: { id: string; name: string; totalMinor: string; count: number }[];
}) {
  const hidden = useAmountsHidden();
  return (
    <section className="dr-card">
      <div className="dr-card__top">
        <h2>{title}</h2>
      </div>
      <ul className="dr-shares dr-given__shares">
        {shareRows(rows, hidden).map((row) => (
          <li key={row.id}>
            <span>
              {row.name}
              <b>
                <Money minor={row.totalMinor} />
              </b>
            </span>
            <i aria-hidden="true">
              <i style={{ width: row.width }} />
            </i>
            <small>{row.gifts}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

const Tally = ({ name, tally }: { name: string; tally: GiftTally }) => (
  <div>
    <dt>{name}</dt>
    <dd>
      <b>
        <Money minor={tally.totalMinor} />
      </b>
      <small>{giftCount(tally.count)}</small>
    </dd>
  </div>
);
