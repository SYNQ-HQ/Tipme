import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { DashboardSummary, EarningsFigures } from '@tipme/contracts';
import {
  useEarnings,
  useEarningsFigures,
  useEarningsPeriod,
  useEarningsTrend,
  useProPriceMinor,
} from '@/app/dashboard/earnings/use-earnings';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { useOnline } from '@/components/use-online';
import { PRO } from '@/lib/dashboard-nav';
import { updatedLabel } from '@/lib/live-merge';
import {
  averageMinor,
  monthYear,
  sourceShares,
  trendBars,
  trendTotal,
  type TrendUnit,
} from '@/lib/poster-earnings';
import {
  bestTile,
  chartWords,
  earnedFrom,
  feeLabel,
  freeProLine,
  heldNotices,
  proKeptLine,
  tipCount,
} from '@/lib/redesign-earnings';
import { LookBackRows } from '~/home/look-back-rows';
import { Money } from '~/ui/money';
import {
  Bones,
  Card,
  Chips,
  Columns,
  Empty,
  LoadFailed,
  Notice,
  Stack,
} from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen, type Reads } from '~/ui/screen';
import { BRAND, GAP, RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Said } from '~/withdraw/parts';
import { Chart } from './chart';
import { CardQuiet, PartFailed, Total } from './parts';
import { PeriodCard } from './period-card';

type Model = ReturnType<typeof useEarnings>;

/** What was kept, from whom and when. Drawing only: every read is use-earnings.ts, the website's. */
export function Earnings() {
  const model = useEarnings();
  const { share } = useShareLink();
  const { data, error, reload } = model.summary;
  if (!data)
    return (
      <Frame model={model}>
        {error ? <LoadFailed onRetry={reload} /> : <Waiting />}
      </Frame>
    );
  if (data.allTime.tips === 0)
    return (
      <Frame model={model}>
        <Empty
          title="Your earnings start with your first tip"
          body="Share your link or put your QR where people can see it."
          action={{ label: 'Share my link', onPress: () => void share() }}
        />
      </Frame>
    );
  return model.pro ? (
    <ProEarnings model={model} />
  ) : (
    <FreeEarnings model={model} {...data.allTime} />
  );
}

function Frame({
  model,
  reads = [],
  children,
}: {
  model: Model;
  reads?: Reads;
  children: ReactNode;
}) {
  const online = useOnline();
  const { summary } = model;
  const any = summary.data !== null && summary.data.allTime.tips > 0;
  return (
    <Screen
      title="Earnings"
      testID="earnings"
      reads={[summary, ...reads]}
      lead={
        summary.error === 'refresh' && summary.updatedAt
          ? updatedLabel(summary.updatedAt)
          : undefined
      }
      end={
        any && (
          <Button
            small
            kind="ground"
            label={online ? 'Download' : 'Download when online'}
            disabled={!online}
            onPress={() => void model.downloadCsv()}
          />
        )
      }
    >
      <Said text={model.download} />
      {any && model.held && <Held summary={model.held} />}
      {children}
    </Screen>
  );
}

const Waiting = () => (
  <>
    <Card>
      <Bones label="Loading your earnings" heights={[44, 32, 110]} />
    </Card>
    <TilesWaiting />
  </>
);

/** Money counted here that can't be withdrawn yet (You collect); nothing for everyone else. */
const Held = ({ summary }: { summary: DashboardSummary }) =>
  heldNotices(summary).map((notice) => (
    <Notice
      key={notice.id}
      title={
        <>
          <Money minor={notice.minor} /> {notice.title}
        </>
      }
      body={notice.body}
    />
  ));

function Tile({
  label,
  small,
  children,
}: {
  label: string;
  small?: ReactNode;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View accessible style={[styles.tile, { backgroundColor: t.card }]}>
      <Txt kind="tiny" color={t.cardQuiet}>
        {label}
      </Txt>
      <Txt
        kind="lead"
        color={t.cardInk}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        style={styles.tileValue}
      >
        {children}
      </Txt>
      {small && (
        <Txt kind="tiny" color={t.cardQuiet}>
          {small}
        </Txt>
      )}
    </View>
  );
}
const TilesWaiting = () => (
  <View style={styles.tiles}>
    {[1, 2, 3, 4].map((n) => (
      <TileBone key={n} />
    ))}
  </View>
);
function TileBone() {
  const t = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: t.card }]}>
      <Bones label="Loading" heights={[18, 26]} />
    </View>
  );
}

type Best = { label: string; value: string; minor: string | null };
const BestTile = ({ best }: { best: Best }) => (
  <Tile label={best.label} small={best.minor && <Money minor={best.minor} />}>
    {best.value}
  </Tile>
);

/** What supporters gave, the average, the fee, and the best one: Free's and Pro's. */
const FigureTiles = ({
  figures,
  best,
}: {
  figures: EarningsFigures;
  best: Best;
}) => (
  <View testID="earnings-tiles" style={styles.tiles}>
    <Tile label="Supporters gave">
      <Money minor={figures.grossMinor} />
    </Tile>
    <Tile label="Average tip">
      {figures.averageGrossMinor ? (
        <Money minor={figures.averageGrossMinor} />
      ) : (
        'None yet'
      )}
    </Tile>
    <Tile label={feeLabel(figures.grossMinor, figures.feesMinor)}>
      <Money minor={figures.feesMinor} />
    </Tile>
    <BestTile best={best} />
  </View>
);

/** Each source TipMe can tell apart, as a share of what was kept. */
function Sources({
  figures,
  failed,
}: {
  figures: EarningsFigures | null;
  failed: boolean;
}) {
  const t = useTheme();
  const rows = figures ? sourceShares(figures.sources) : [];
  return (
    <Card
      title="Where tips came from"
      link={{ label: 'Campaigns', href: '/dashboard/campaigns' }}
    >
      {figures ? (
        rows.length > 0 ? (
          <View style={styles.shares}>
            {rows.map((row) => (
              <View
                key={row.key}
                accessible
                accessibilityLabel={`${row.label}, ${row.percent}%`}
              >
                <View style={styles.share}>
                  <Txt
                    kind="small"
                    weight={600}
                    color={t.cardInk}
                    style={styles.grow}
                  >
                    {row.label}
                  </Txt>
                  <Txt kind="small" weight={700} color={t.cardInk}>
                    {`${row.percent}%`}
                  </Txt>
                </View>
                <View style={styles.track}>
                  <View
                    style={[
                      styles.filled,
                      { width: row.width as `${number}%` },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <CardQuiet>Nothing in this range yet.</CardQuiet>
        )
      ) : failed ? (
        <CardQuiet>
          We couldn’t load this part. The rest is up to date.
        </CardQuiet>
      ) : (
        <Bones label="Loading where tips came from" heights={[34, 34]} />
      )}
    </Card>
  );
}

const SeePro = () => (
  <View style={styles.act}>
    <Button small kind="white" label="See Pro" href={PRO} />
  </View>
);

/** What Pro kept, or would have kept, from each tip's own recorded fee. */
function PlanCard({
  figures,
  unit,
}: {
  figures: EarningsFigures;
  unit: TrendUnit;
}) {
  const t = useTheme();
  const priceMinor = useProPriceMinor();
  const kept = figures.proKept;
  if (!kept) return null;
  const free = kept.basis === 'free';
  return (
    <Card testID="earnings-plan">
      <Txt kind="lead" color={t.cardInk} accessibilityRole="header">
        {free ? 'On Pro you’d have kept ' : 'Pro kept '}
        <Money minor={kept.amountMinor} />
        {free ? ' more' : ' more for you'}
      </Txt>
      <CardQuiet>
        {free
          ? freeProLine(kept, priceMinor)
          : proKeptLine(kept, unit, priceMinor)}
      </CardQuiet>
      {free && <SeePro />}
    </Card>
  );
}

const RANGES: { id: TrendUnit; label: string }[] = [
  { id: 'week', label: 'Weeks' },
  { id: 'month', label: 'Months' },
  { id: 'year', label: 'Years' },
];

function ProEarnings({ model }: { model: Model }) {
  const { unit, setUnit, trend } = useEarningsTrend();
  const read = useEarningsFigures(unit);
  const period = useEarningsPeriod('week');
  const hidden = useAmountsHidden();
  // An answer for another range is not this range's.
  const points = trend.data?.unit === unit ? trend.data.points : null;
  const figures = read.data?.unit === unit ? read.data : null;
  const chartFailed = !points && trend.error !== null;
  const figuresFailed = !figures && read.error !== null;
  const total = points
    ? trendTotal(points)
    : figures && { netMinor: figures.netMinor, tips: figures.tips };
  const best = points && bestTile(unit, points);
  const average = total && averageMinor(total.netMinor, total.tips);
  return (
    <Frame model={model} reads={[trend, read, period.panel]}>
      <Card>
        <Chips
          fill
          label="Range"
          options={RANGES}
          value={unit}
          onChange={setUnit}
        />
        {total ? (
          <View style={styles.total}>
            <Total testID="earnings-total">
              <Money minor={total.netMinor} />
            </Total>
            <CardQuiet>
              {points
                ? earnedFrom(unit, points, total.tips)
                : `You kept this from ${tipCount(total.tips)}, after TipMe’s fee`}
            </CardQuiet>
          </View>
        ) : (
          !(chartFailed && figuresFailed) && (
            <Bones label="Loading your earnings" heights={[44, 24]} />
          )
        )}
        {points ? (
          total !== null &&
          total.tips > 0 && (
            <Chart
              every={3}
              flat={hidden}
              words={chartWords(unit, points, hidden)}
              bars={trendBars(points, unit)}
            />
          )
        ) : chartFailed ? (
          <PartFailed
            words={
              total
                ? 'We couldn’t load the chart.'
                : 'We couldn’t load this range.'
            }
            onRetry={() =>
              Promise.all([
                trend.reload(),
                figuresFailed ? read.reload() : undefined,
              ])
            }
          />
        ) : (
          <View style={styles.total}>
            <Bones label="Loading the chart" heights={[110]} />
          </View>
        )}
      </Card>
      {figures ? (
        <FigureTiles
          figures={figures}
          best={
            best ?? { label: `Best ${unit}`, value: 'Not loaded', minor: null }
          }
        />
      ) : figuresFailed ? (
        total &&
        best && (
          // The figures can't be read: what the chart's own points say.
          <View testID="earnings-tiles" style={styles.tiles}>
            <Tile label="Tips">{total.tips.toLocaleString('en-NG')}</Tile>
            <Tile label="Average you kept">
              {average ? <Money minor={average} /> : 'None yet'}
            </Tile>
            <BestTile best={best} />
          </View>
        )
      ) : (
        <TilesWaiting />
      )}
      <Columns>
        <PeriodCard {...period} />
        <Stack>
          <Sources figures={figures} failed={figuresFailed} />
          <LookBack pro />
          {figures && <PlanCard figures={figures} unit={unit} />}
        </Stack>
      </Columns>
    </Frame>
  );
}

const LookBack = ({ pro }: { pro: boolean }) => (
  <Card label="Look back" style={styles.lookBack}>
    <LookBackRows pro={pro} />
  </Card>
);

/** The Free view's example bars: never the person's own numbers. */
const EXAMPLE = [2, 3, 3, 4, 3, 5, 4, 6, 5, 7, 6, 8].map(
  (value, index, all) => ({
    key: String(index),
    label: '',
    scale: value / 8,
    best: index === all.length - 1,
  }),
);

function FreeEarnings({
  model,
  netMinor,
  tips,
}: {
  model: Model;
  netMinor: string;
  tips: number;
}) {
  const t = useTheme();
  const read = useEarningsFigures('all');
  const figures = read.data?.unit === 'all' ? read.data : null;
  const failed = !figures && read.error !== null;
  return (
    <Frame model={model} reads={[read]}>
      <Card>
        <Total testID="earnings-total">
          <Money minor={netMinor} />
        </Total>
        <CardQuiet>
          {`You kept this from ${tipCount(tips)}, all time, after TipMe’s fee`}
        </CardQuiet>
      </Card>
      {figures ? (
        <FigureTiles
          figures={figures}
          best={{
            label: 'Best month',
            value: figures.best ? monthYear(figures.best.from) : 'None yet',
            minor: figures.best?.netMinor ?? null,
          }}
        />
      ) : (
        !failed && <TilesWaiting />
      )}
      <Columns>
        <Stack>
          <Card>
            <View style={styles.exampleTop}>
              <Txt
                kind="card"
                color={t.cardInk}
                accessibilityRole="header"
                style={styles.grow}
              >
                See how your tips grow
              </Txt>
              <View style={styles.exampleTag}>
                <Txt kind="label" weight={700} color={t.cardInk}>
                  Example
                </Txt>
              </View>
            </View>
            <View style={styles.example}>
              <Chart words="An example chart, not your tips" bars={EXAMPLE} />
            </View>
            <CardQuiet>
              With Pro you see 12 weeks or 12 months at a glance, and what
              changed.
            </CardQuiet>
            {!figures?.proKept && <SeePro />}
          </Card>
          <Sources figures={figures} failed={failed} />
        </Stack>
        <Stack>
          {figures && <PlanCard figures={figures} unit="year" />}
          <LookBack pro={false} />
        </Stack>
      </Columns>
    </Frame>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  tileValue: { lineHeight: 29 },
  total: { marginTop: 12 },
  act: { marginTop: 14 },
  shares: { gap: 12, marginTop: 8 },
  share: { flexDirection: 'row', gap: 10 },
  track: {
    height: 8,
    marginTop: 6,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#ffffff1c',
  },
  filled: { height: 8, borderRadius: 4, backgroundColor: BRAND.pale },
  lookBack: { paddingVertical: 10 },
  exampleTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  exampleTag: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    backgroundColor: '#ffffff1c',
  },
  example: { opacity: 0.55 },
});
