'use client';
import { useEffect, useId, useState, type ReactNode } from 'react';
import type {
  GiftTally,
  GivingOrganisationDetail,
  GivingOverview,
} from '@tipme/contracts';
import { GIVING_FREE_RANGE_DAYS } from '@tipme/domain';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { usePanel } from '@/components/dashboard/use-panel';
import { overviewPath } from '@/lib/giving/dashboard-api';
import { lagosToday, type PeriodKind } from '@/lib/giving/dashboard-period';
import { givingPartsFor } from '@/lib/redesign-giving';
import {
  chartWords,
  giftCount,
  givenBars,
  givenRange,
  periodWords,
  shareRows,
  tooManyDays,
} from '@/lib/redesign-giving-given';
import { Chart } from './chart';
import { Bone, LoadFailedCard, Money } from './parts';

type Period = { from: string; to: string };
const KINDS: readonly [PeriodKind, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['quarter', '3 months'],
  ['custom', 'Dates'],
];

/** The Lagos day, looked at again whenever someone comes back to the page. */
function useLagosToday() {
  const [today, setToday] = useState(() => lagosToday());
  useEffect(() => {
    const look = () => setToday(lagosToday());
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
    };
  }, []);
  return today;
}

/** What was given (batch 9, approved 27 Dec 2026): how much, then what for, where and how. */
export function GivingGiven({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const today = useLagosToday();
  const [kind, setKind] = useState<PeriodKind>('month');
  const [dates, setDates] = useState(() => givenRange('month', today));
  const [refused, setRefused] = useState(false);
  const [said, say] = useState('');
  const period = kind === 'custom' ? dates : givenRange(kind, today);
  const path = overviewPath(organisation.id, period);
  const tooMany = <TooMany organisation={organisation} />;
  return (
    <div className="dr-given">
      <div className="dr-seg dr-seg--ground" role="group" aria-label="How long">
        {KINDS.map(([option, words]) => (
          <button
            key={option}
            type="button"
            aria-pressed={kind === option}
            onClick={() => {
              setRefused(false);
              setKind(option);
            }}
          >
            {words}
          </button>
        ))}
      </div>
      <p className="sr-only" role="status">
        {said}
      </p>
      {kind === 'custom' && (
        <Dates
          today={today}
          shown={dates}
          onShow={(chosen) => {
            const no = tooManyDays(organisation.plan, chosen);
            setRefused(no);
            if (!no) setDates(chosen);
          }}
        >
          {refused && tooMany}
        </Dates>
      )}
      {!refused && (
        <Answer
          // Its own reads for its own days: never the last ones' total under these words.
          key={path}
          path={path}
          organisation={organisation}
          kind={kind}
          when={periodWords(kind, period, today)}
          say={say}
          tooMany={tooMany}
        />
      )}
    </div>
  );
}

function TooMany({
  organisation: { plan, role },
}: {
  organisation: GivingOrganisationDetail;
}) {
  if (plan === 'pro')
    return (
      <p className="dr-problem" role="alert">
        That’s more than 3 years. Choose closer dates.
      </p>
    );
  return (
    <p className="dr-problem" role="alert">
      Giving Free shows up to {GIVING_FREE_RANGE_DAYS} days at a time. Choose
      closer dates
      {givingPartsFor(role).some(({ id }) => id === 'plan') ? (
        <>
          , or <a href="#plan">see the plan</a>.
        </>
      ) : (
        '.'
      )}
    </p>
  );
}

function Dates({
  today,
  shown,
  onShow,
  children,
}: {
  today: string;
  shown: Period;
  onShow: (dates: Period) => void;
  children: ReactNode;
}) {
  const id = useId();
  const [draft, setDraft] = useState(shown);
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
    <form
      className="dr-panel dr-given__dates"
      onSubmit={(event) => {
        event.preventDefault();
        onShow(draft);
      }}
    >
      {field('from', 'From')}
      {field('to', 'To')}
      <button type="submit" className="dr-btn dr-btn--purple">
        Show
      </button>
      {children}
    </form>
  );
}

function Answer({
  path,
  organisation,
  kind,
  when,
  say,
  tooMany,
}: {
  path: string;
  organisation: GivingOrganisationDetail;
  kind: PeriodKind;
  when: string;
  say: (words: string) => void;
  tooMany: ReactNode;
}) {
  const { data, error, failedStatus, reload } = usePanel<GivingOverview>(path);
  const count = data?.count;
  useEffect(() => {
    // The amount is on the screen, where it can be hidden.
    if (count !== undefined) say(`Given ${when}: ${giftCount(count)}.`);
  }, [count, when, say]);
  if (data)
    return (
      <Figures
        organisation={organisation}
        data={data}
        kind={kind}
        when={when}
      />
    );
  // The plan ended while this page was open.
  if (failedStatus === 409)
    return <section className="dr-panel dr-given__dates">{tooMany}</section>;
  if (error) return <LoadFailedCard onRetry={reload} />;
  return (
    <section className="dr-card dr-bones" role="status">
      <span className="sr-only">Loading what was given</span>
      <Bone height={28} width="40%" />
      <Bone height={54} width="70%" />
      <Bone height={118} />
    </section>
  );
}

function Figures({
  organisation,
  data,
  kind,
  when,
}: {
  organisation: GivingOrganisationDetail;
  data: GivingOverview;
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
