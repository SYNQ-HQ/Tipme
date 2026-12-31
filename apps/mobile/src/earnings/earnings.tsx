import { useEffect, useState, type ReactNode } from 'react';
import type {
  EarningsFigures,
  EarningsPeriod,
  EarningsSummary,
  EarningsTrend,
  MonthlyRecapListItem,
  WeeklyReportData,
} from '@tipme/contracts';
import {
  useEarnings,
  useEarningsFigures,
  useEarningsPeriod,
} from '@/app/dashboard/earnings/use-earnings';
import { usePaidTipsIn } from '@/components/dashboard/range-tips';
import { usePanel } from '@/components/dashboard/use-panel';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { useOnline } from '@/components/use-online';
import { PRO } from '@/lib/dashboard-nav';
import { isoWeekRange } from '@/lib/iso-week';
import { monthNameOf } from '@/lib/month-share';
import { monthYear, sourceShares } from '@/lib/poster-earnings';
import {
  feeLabel,
  heldNotices,
  periodFacts,
  periodShown,
} from '@/lib/redesign-earnings';
import { Columns } from '~/pad/columns';
import { useColumns } from '~/pad/room';
import { Stale } from '~/reports/parts';
import { DOWNLOAD } from '~/ui/bar';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, Bone, Chips, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen, type Reads } from '~/ui/screen';
import { say } from '~/ui/toast';
import { useReadOut } from '~/withdraw/parts';
import {
  barsOf,
  bestOf,
  changeLine,
  nameOf,
  PERIODS,
  rangeOf,
  spanName,
  weekCode,
} from './look';
import { ShareOf } from './share-of';
import { Kept, StretchBones, StretchCard, StretchFailed } from './stretch';

const TIPS = ['tips.changed'] as const;
const NAME = 'Earnings';
type Model = ReturnType<typeof useEarnings>;

/**
 * The iPhone's Earnings (the board, batch 24): one week, month or year at a time. Every read is
 * use-earnings.ts, the website's; what people gave, the fee and where tips came from are counted by the server
 * over a longer stretch only, so they stand under its name.
 */
export function Earnings() {
  const model = useEarnings();
  const { share } = useShareLink();
  const { data, error, reload } = model.summary;
  if (!data)
    return (
      <Screen
        title={NAME}
        testID="earnings"
        reads={[model.summary]}
        middle={error !== null}
      >
        {error ? (
          <LoadFailed onRetry={reload} />
        ) : (
          <>
            <Bone height={36} />
            <RowBones rows={6} label="Loading your earnings" />
          </>
        )}
      </Screen>
    );
  if (data.allTime.tips === 0)
    return (
      <Screen title={NAME} testID="earnings" reads={[model.summary]} middle>
        <Alone
          icon="news"
          title="Nothing to add up yet"
          body="What you keep each week will show here."
        >
          <Button
            kind="purple"
            label="Share link"
            onPress={() => void share()}
          />
        </Alone>
      </Screen>
    );
  return model.pro ? (
    <ProEarnings model={model} />
  ) : (
    <FreeEarnings model={model} summary={data} />
  );
}

function Frame({
  model,
  reads,
  period,
  onPeriod,
  stretch,
  facts,
  back,
  counted,
}: {
  model: Model;
  reads: Reads;
  period: EarningsPeriod;
  onPeriod: (next: EarningsPeriod) => void;
  /** The week, month or year on screen, and what there is to say about it. */
  stretch: ReactNode;
  facts: ReactNode;
  /** The way to its picture. */
  back: ReactNode;
  counted: ReactNode;
}) {
  const online = useOnline();
  const beside = useColumns();
  const { summary, held, download, downloadCsv } = model;
  useEffect(() => {
    if (download) say(download);
  }, [download]);
  const chips = (
    <Chips
      fill
      label="How long"
      options={PERIODS}
      value={period}
      onChange={onPeriod}
    />
  );
  return (
    <Screen
      title={NAME}
      columns
      testID="earnings"
      reads={[summary, ...reads]}
      act={{
        label: 'Download',
        icon: DOWNLOAD,
        disabled: !online,
        onPress: () => void downloadCsv(),
      }}
    >
      {summary.error === 'refresh' && <Stale read={summary} />}
      {!beside && chips}
      {/* Counted here, and not to be withdrawn yet (You collect); nothing for everyone else. */}
      {held &&
        heldNotices(held).map((notice) => (
          <Notice
            key={notice.id}
            title={
              <>
                <Money minor={notice.minor} /> {notice.title}
              </>
            }
            body={notice.body}
          />
        ))}
      {/* The bars at the left on an iPad, with the way to their picture; every figure at the right. */}
      <Columns
        aside={
          <>
            {facts}
            {!beside && back}
            {counted}
          </>
        }
      >
        {beside && chips}
        {stretch}
        {beside && back}
      </Columns>
    </Screen>
  );
}

function ProEarnings({ model }: { model: Model }) {
  const {
    period,
    at,
    choose,
    panel,
    view: read,
    step,
  } = useEarningsPeriod('week');
  const figures = useEarningsFigures(period);
  const months = usePanel<EarningsTrend>('/v1/me/earnings/trend?unit=month', {
    live: TIPS,
  });
  // While the next one is read, or can't be, the last one never stands under its name.
  const view = read && periodShown(read, period, at) ? read : null;
  const tips = usePaidTipsIn(
    view ? `${view.period} ${view.from} ${view.tips} ${view.netMinor}` : '',
    view && rangeOf(view),
  );
  const bars = view && barsOf(view, tips, months.data?.points ?? null);
  const best = view && bestOf(view, bars);
  const { facts, optIn } = view
    ? periodFacts(view)
    : { facts: [], optIn: false };
  const name = view ? nameOf(view) : '';
  const week = useWeekBack(view?.complete ? weekCode(view.from) : null);
  const month = useMonthBack(view?.complete ? view.from.slice(0, 7) : null);
  useReadOut(at !== null ? name : '');
  return (
    <Frame
      model={model}
      reads={[panel, figures, months]}
      period={period}
      onPeriod={choose}
      stretch={
        <StretchCard
          name={name}
          steps={{
            earlier: view?.hasEarlier ? () => step(-1) : null,
            later: view?.complete ? () => step(1) : null,
          }}
        >
          {view ? (
            <Kept
              key={`${view.period} ${view.from}`}
              period={view.period}
              name={name}
              minor={view.netMinor}
              line={changeLine(view)}
              bars={bars}
            />
          ) : panel.error ? (
            <StretchFailed
              period={period}
              onRetry={() => void panel.reload()}
            />
          ) : (
            <StretchBones />
          )}
        </StretchCard>
      }
      facts={
        view && (
          <Section
            foot={
              facts.length > 0
                ? [
                    ...facts,
                    optIn &&
                      'Only supporters who chose to be recognised are counted.',
                  ]
                    .filter(Boolean)
                    .join(' ')
                : undefined
            }
          >
            <ValueRow label="Tips">
              {view.tips.toLocaleString('en-NG')}
            </ValueRow>
            {view.averageMinor && (
              <ValueRow label="Average you kept">
                <Money minor={view.averageMinor} />
              </ValueRow>
            )}
            {best && <ValueRow label={best.label}>{best.value}</ValueRow>}
          </Section>
        )
      }
      back={
        view &&
        period !== 'year' && <BackRow back={period === 'week' ? week : month} />
      }
      counted={<Counted figures={figures} unit={period} />}
    />
  );
}

/** The totals everyone has, against the same days before; the bars and the weeks before are Pro's. */
function FreeEarnings({
  model,
  summary,
}: {
  model: Model;
  summary: EarningsSummary;
}) {
  const [period, setPeriod] = useState<EarningsPeriod>('week');
  const figures = useEarningsFigures('all');
  const week = useWeekBack(null);
  const own = {
    week: { ...summary.thisWeek, from: summary.today },
    month: summary.thisMonth,
    year: summary.thisYear,
  }[period];
  const previous =
    'previous' in own ? own.previous : { netMinor: '0', tips: 0 };
  const view = {
    period,
    from: own.from,
    complete: false,
    netMinor: own.netMinor,
    previous: { ...previous, from: '' },
  };
  return (
    <Frame
      model={model}
      reads={[figures]}
      period={period}
      onPeriod={setPeriod}
      stretch={
        <StretchCard name={nameOf(view)}>
          <Kept
            period={period}
            name={nameOf(view)}
            minor={own.netMinor}
            line={changeLine(view)}
            bars={null}
          />
        </StretchCard>
      }
      facts={
        <Section>
          <ValueRow label="Tips">{own.tips.toLocaleString('en-NG')}</ValueRow>
        </Section>
      }
      back={period === 'week' && <BackRow back={week} />}
      counted={<Counted figures={figures} unit="all" />}
    />
  );
}

type Back = { title: string; value?: string; href: string } | null;
/** The way to a finished week's or month's picture: the one on screen (`of`), or the newest there is. */
const BackRow = ({ back }: { back: Back }) =>
  back && (
    <Section>
      <ListRow {...back} />
    </Section>
  );

function useWeekBack(of: string | null): Back {
  const reports = usePanel<{ week: string; data: WeeklyReportData }[]>(
    '/v1/me/reports',
    { live: ['reports.changed'] },
  );
  const week = reports.data?.find((one) => !of || one.week === of)?.week;
  return week
    ? {
        title: 'Share your week',
        value: isoWeekRange(week)?.label,
        href: `/dashboard/reports/${week}`,
      }
    : null;
}

/** Pro's: the server gives a Free account none. */
function useMonthBack(of: string | null): Back {
  const recaps = usePanel<MonthlyRecapListItem[]>('/v1/me/recaps');
  const month = recaps.data?.find((one) => !of || one.month === of)?.month;
  return month
    ? {
        title: 'Share your month',
        value: monthNameOf(month),
        href: `/dashboard/reports/month/${month}`,
      }
    : null;
}

/** What is counted over the longer stretch: what people gave, TipMe's part of it, and where it came from. */
function Counted({
  figures: read,
  unit,
}: {
  figures: ReturnType<typeof useEarningsFigures>;
  unit: EarningsFigures['unit'];
}) {
  // An answer for another stretch is not this one's.
  const figures = read.data?.unit === unit ? read.data : null;
  if (!figures)
    return read.error ? (
      <Notice
        quiet
        body="We couldn’t load the rest."
        action={{ label: 'Try again', onPress: () => void read.reload() }}
      />
    ) : (
      <RowBones rows={4} label="Loading the rest" />
    );
  const { proKept, best } = figures;
  const free = proKept?.basis === 'free';
  const shares = sourceShares(figures.sources);
  return (
    <>
      <Section name={spanName(unit, figures.from)}>
        {unit === 'all' && (
          <ValueRow label="Tips">
            {figures.tips.toLocaleString('en-NG')}
          </ValueRow>
        )}
        <ValueRow label="People gave">
          <Money minor={figures.grossMinor} />
        </ValueRow>
        <ValueRow label={feeLabel(figures.grossMinor, figures.feesMinor)}>
          <Money minor={figures.feesMinor} />
        </ValueRow>
        <ValueRow label="You kept">
          <Money minor={figures.netMinor} />
        </ValueRow>
        {figures.averageGrossMinor && (
          <ValueRow label="Average tip">
            <Money minor={figures.averageGrossMinor} />
          </ValueRow>
        )}
        {best && <ValueRow label="Best month">{monthYear(best.from)}</ValueRow>}
        {proKept && !free && (
          <ValueRow label="Saved with Pro">
            <Money minor={proKept.amountMinor} />
          </ValueRow>
        )}
      </Section>
      {shares.length > 0 && (
        <Section heading="Where tips came from">
          {shares.map((share) => (
            <ShareOf
              key={share.key}
              label={share.label}
              percent={share.percent}
              width={share.width}
            />
          ))}
        </Section>
      )}
      {unit === 'all' && (
        <Section>
          <ListRow
            title={
              proKept && free ? (
                <>
                  On Pro you’d have kept <Money minor={proKept.amountMinor} />{' '}
                  more
                </>
              ) : (
                'See more with Pro'
              )
            }
            small="And you’d see every week, month and year in bars."
            href={PRO}
          />
        </Section>
      )}
    </>
  );
}
