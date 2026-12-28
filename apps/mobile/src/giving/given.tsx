import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  GiftTally,
  GivingOrganisationDetail,
  GivingOverview,
} from '@tipme/contracts';
import { GIVING_FREE_RANGE_DAYS } from '@tipme/domain';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { usePanel } from '@/components/dashboard/use-panel';
import { overviewPath } from '@/lib/giving/dashboard-api';
import type { PeriodKind } from '@/lib/giving/dashboard-period';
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
import { Money } from '~/ui/money';
import { Bones, Card, Chips, LoadFailed, Panel, Problem } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { DayField } from './choose';
import { useLagosToday } from './lagos-day';
import { useReadAgain, type ReadAgain } from './page';
import { Big } from './parts';
import { placeOf } from './places';

type Period = { from: string; to: string };
const KINDS: { id: PeriodKind; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: '3 months' },
  { id: 'custom', label: 'Dates' },
];

/** What was given: how much, then what for, where and how. */
export function GivingGiven({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const today = useLagosToday();
  const [kind, setKind] = useState<PeriodKind>('month');
  const [dates, setDates] = useState(() => givenRange('month', today));
  const [refused, setRefused] = useState(false);
  const reload = useRef<(() => Promise<void>) | null>(null);
  const period = kind === 'custom' ? dates : givenRange(kind, today);
  const path = overviewPath(organisation.id, period);
  const tooMany = <TooMany organisation={organisation} />;
  return (
    <Screen
      title="Given"
      testID="giving-given"
      reads={[{ reload: async () => reload.current?.() }]}
    >
      <Chips
        label="How long"
        on="ground"
        bleed={16}
        options={KINDS}
        value={kind}
        onChange={(next) => {
          setRefused(false);
          setKind(next);
        }}
      />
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
          tooMany={tooMany}
          readAgain={reload}
        />
      )}
    </Screen>
  );
}

function TooMany({
  organisation: { id, plan, role },
}: {
  organisation: GivingOrganisationDetail;
}) {
  const t = useTheme();
  if (plan === 'pro')
    return <Problem>That’s more than 3 years. Choose closer dates.</Problem>;
  return (
    <>
      <Problem>
        {`Giving Free shows up to ${GIVING_FREE_RANGE_DAYS} days at a time. Choose closer dates.`}
      </Problem>
      {givingPartsFor(role).some((part) => part.id === 'plan') && (
        <TextButton
          label="See the plan"
          href={placeOf(id, 'plan')}
          color={t.sheetLink}
        />
      )}
    </>
  );
}

/** Two days to choose, and what to do with them. */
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
  const [draft, setDraft] = useState(shown);
  return (
    <Panel style={styles.dates}>
      <DayField
        label="From"
        value={draft.from}
        max={today}
        onChange={(from) => setDraft({ ...draft, from })}
      />
      <DayField
        label="To"
        value={draft.to}
        min={draft.from}
        max={today}
        onChange={(to) => setDraft({ ...draft, to })}
      />
      <Button
        label="Show"
        kind="purple"
        full
        disabled={draft.from > draft.to}
        onPress={() => onShow(draft)}
        style={styles.show}
      />
      {children}
    </Panel>
  );
}

function Answer({
  path,
  organisation,
  kind,
  when,
  tooMany,
  readAgain,
}: {
  path: string;
  organisation: GivingOrganisationDetail;
  kind: PeriodKind;
  when: string;
  tooMany: ReactNode;
  readAgain: ReadAgain;
}) {
  const { data, error, failedStatus, reload } = usePanel<GivingOverview>(path);
  useReadAgain(readAgain, reload);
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
  if (failedStatus === 409) return <Panel>{tooMany}</Panel>;
  if (error) return <LoadFailed onRetry={reload} />;
  return (
    <Card>
      <Bones heights={[28, 54, 118]} label="Loading what was given" />
    </Card>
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
  const t = useTheme();
  const hidden = useAmountsHidden();
  const none = data.count === 0;
  return (
    <>
      <Card>
        <Txt kind="small" color={t.cardQuiet} accessibilityLiveRegion="polite">
          Given {when}
        </Txt>
        <Big>
          <Money minor={none ? '0' : data.totalMinor} />
        </Big>
        <Txt kind="small" color={t.cardQuiet}>
          {none ? (
            `No gifts ${kind === 'custom' ? 'on those dates' : when}.`
          ) : (
            <>
              {giftCount(data.count)}, <Money minor={data.averageMinor} /> each
              on average
            </>
          )}
        </Txt>
        {!none && (
          <Bars
            bars={givenBars(data.trend, kind)}
            words={chartWords(data.trend, when, hidden)}
            flat={hidden}
          />
        )}
      </Card>
      {!none && (
        <>
          <Shares
            title="What it was for"
            rows={data.byCategory.map((row) => ({
              ...row,
              id: row.categoryId,
            }))}
          />
          {data.byBranch && data.byBranch.length > 0 && (
            <Shares
              title="Where"
              rows={data.byBranch.map((row) => ({ ...row, id: row.branchId }))}
            />
          )}
          <Card title="How people gave">
            <View style={styles.how}>
              <Tally name="QR code" tally={data.bySource.qr} />
              <Tally name="Your link" tally={data.bySource.link} />
              {data.byMethod && (
                <>
                  <Tally name="Card" tally={data.byMethod.card} />
                  <Tally
                    name="Bank transfer"
                    tally={data.byMethod.bank_transfer}
                  />
                </>
              )}
            </View>
            {!data.byMethod && organisation.plan === 'free' && (
              <Txt kind="small" color={t.cardQuiet} style={styles.pro}>
                Giving Pro also shows card and bank transfer.
              </Txt>
            )}
          </Card>
        </>
      )}
    </>
  );
}

/** A row of bars, said in words too. Flat while amounts are hidden: heights would give them away. */
function Bars({
  bars,
  words,
  flat,
}: {
  bars: ReturnType<typeof givenBars>;
  words: string;
  flat: boolean;
}) {
  const t = useTheme();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={words}
      style={styles.chart}
    >
      <View style={[styles.poles, { gap: bars.length > 10 ? 2 : 8 }]}>
        {bars.map((bar) => (
          <View key={bar.key} style={styles.pole}>
            <View
              style={{
                height: `${flat ? 0 : Math.round(bar.scale * 100)}%`,
                minHeight: 3,
                borderRadius: bars.length > 10 ? 3 : 7,
                backgroundColor: bar.best && !flat ? BRAND.pale : BRAND.purple,
              }}
            />
          </View>
        ))}
      </View>
      <View style={styles.labels}>
        {bars.map((bar, i) =>
          bar.label ? (
            // Over its own bar, however narrow that is.
            <Txt
              key={bar.key}
              kind="label"
              color={t.cardQuiet}
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
              style={[
                styles.label,
                { left: `${((i + 0.5) / bars.length) * 100}%` },
                i === 0 && bars.length > 10 ? styles.firstLabel : null,
              ]}
            >
              {bar.label}
            </Txt>
          ) : null,
        )}
      </View>
    </View>
  );
}

function Shares({
  title,
  rows,
}: {
  title: string;
  rows: { id: string; name: string; totalMinor: string; count: number }[];
}) {
  const t = useTheme();
  const hidden = useAmountsHidden();
  return (
    <Card title={title}>
      {shareRows(rows, hidden).map((row) => (
        <View key={row.id} style={styles.share} accessible>
          <View style={styles.shareTop}>
            <Txt weight={600} color={t.cardInk} style={styles.grow}>
              {row.name}
            </Txt>
            <Txt weight={700} color={t.cardInk}>
              <Money minor={row.totalMinor} />
            </Txt>
          </View>
          <View style={[styles.track, { backgroundColor: t.cardLine }]}>
            <View
              style={[styles.meter, { width: row.width as `${number}%` }]}
            />
          </View>
          <Txt kind="tiny" color={t.cardQuiet}>
            {row.gifts}
          </Txt>
        </View>
      ))}
    </Card>
  );
}

function Tally({ name, tally }: { name: string; tally: GiftTally }) {
  const t = useTheme();
  return (
    <View style={styles.tally} accessible>
      <Txt kind="small" color={t.cardQuiet}>
        {name}
      </Txt>
      <Txt kind="strong" color={t.cardInk}>
        <Money minor={tally.totalMinor} />
      </Txt>
      <Txt kind="tiny" color={t.cardQuiet}>
        {giftCount(tally.count)}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  dates: { paddingTop: 8 },
  show: { marginTop: 18 },
  chart: { marginTop: 18 },
  poles: { flexDirection: 'row', height: 88 },
  pole: { flex: 1, minWidth: 0, justifyContent: 'flex-end' },
  labels: { height: 20, marginTop: 6 },
  label: {
    position: 'absolute',
    width: 64,
    marginLeft: -32,
    textAlign: 'center',
    fontSize: 12,
  },
  firstLabel: { marginLeft: 0, left: 0, textAlign: 'left' },
  share: { gap: 6, paddingVertical: 10 },
  shareTop: { flexDirection: 'row', gap: 12, alignItems: 'baseline' },
  grow: { flex: 1, minWidth: 0 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  meter: { height: 8, borderRadius: 4, backgroundColor: BRAND.pale },
  how: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
  tally: { width: '50%', gap: 2, paddingRight: 10 },
  pro: { marginTop: 14 },
});
