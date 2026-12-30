import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingOverview } from '@tipme/contracts';
import { GIVING_FREE_RANGE_DAYS } from '@tipme/domain';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { usePanel } from '@/components/dashboard/use-panel';
import { formatNaira } from '@/lib/demo-amount';
import { overviewPath } from '@/lib/giving/dashboard-api';
import type { PeriodKind } from '@/lib/giving/dashboard-period';
import { giftCount, shareRows, tooManyDays } from '@/lib/redesign-giving-given';
import {
  Kept,
  StretchBones,
  StretchCard,
  StretchFailed,
} from '~/earnings/stretch';
import { Columns } from '~/pad/columns';
import { useColumns } from '~/pad/room';
import { Section } from '~/ui/list';
import { Chips, Notice } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { DateRows } from './date-rows';
import { useLagosToday } from './lagos-day';
import { inGiving, type InGiving } from './place';
import { ShareRow } from './share-row';
import { barsOfGiven, stretchName, stretchOf } from './stretch';

const KINDS: { id: PeriodKind; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: '3 months' },
  { id: 'custom', label: 'Dates' },
];

/** What was given in one week, month, three months or some dates: how much, what for, where and how. */
export const Given = inGiving('Given', Drawn, { part: 'given' });

function Drawn(here: InGiving) {
  const { organisation } = here;
  const today = useLagosToday();
  const [kind, setKind] = useState<PeriodKind>('month');
  const [back, setBack] = useState(0);
  const [dates, setDates] = useState(() => stretchOf('month', 0, today));
  const period = kind === 'custom' ? dates : stretchOf(kind, back, today);
  const step = (by: 1 | -1) => () => {
    buzz.step();
    setBack(back + by);
  };
  const steps =
    kind === 'custom'
      ? undefined
      : { earlier: step(1), later: back > 0 ? step(-1) : null };
  const path = overviewPath(organisation.id, period);
  // Never asked for: the server would refuse them.
  const refused = tooManyDays(organisation.plan, period);
  return (
    <Screen title="Given" small columns testID="giving-given">
      <Columns aside={null}>
        <Chips
          fill
          label="How long"
          options={KINDS}
          value={kind}
          onChange={(next) => {
            // The dates start as what is on screen.
            if (next === 'custom') setDates(period);
            setBack(0);
            setKind(next);
          }}
        />
        {kind === 'custom' && (
          <DateRows {...dates} today={today} onChange={setDates} />
        )}
      </Columns>
      {refused ? (
        <TooMany here={here} />
      ) : (
        <Answer
          // Its own reads for its own days: never the last ones' total under these words.
          key={path}
          path={path}
          here={here}
          kind={kind}
          name={stretchName(kind, back, period, today)}
          steps={steps}
        />
      )}
    </Screen>
  );
}

function TooMany({ here: { organisation, has } }: { here: InGiving }) {
  return (
    <Notice
      body={
        organisation.plan === 'pro'
          ? 'That’s more than 3 years. Choose closer dates.'
          : `Giving Free shows up to ${GIVING_FREE_RANGE_DAYS} days at a time. Choose closer dates.`
      }
      action={
        organisation.plan === 'free' && has('plan')
          ? { label: 'See your plan', href: '/dashboard/giving/page/plan' }
          : undefined
      }
    />
  );
}

function Answer({
  path,
  here,
  kind,
  name,
  steps,
}: {
  path: string;
  here: InGiving;
  kind: PeriodKind;
  name: string;
  steps: Parameters<typeof StretchCard>[0]['steps'];
}) {
  const { data, error, failedStatus, reload } = usePanel<GivingOverview>(path);
  const hidden = useAmountsHidden();
  const wide = useColumns();
  // The plan ended while this page was open.
  if (failedStatus === 409) return <TooMany here={here} />;
  if (!data || data.count === 0)
    return (
      <StretchCard name={name} steps={steps}>
        {data ? (
          <Kept
            verb="Given"
            minor="0"
            line="No gifts"
            bars={null}
            period="month"
            name={name}
          />
        ) : error ? (
          <StretchFailed
            period={kind === 'week' ? 'week' : 'month'}
            onRetry={() => void reload()}
          />
        ) : (
          <StretchBones />
        )}
      </StretchCard>
    );
  const { by, bars } = barsOfGiven(kind, data.trend);
  const rows = <T extends { name: string; totalMinor: string; count: number }>(
    all: readonly T[],
  ) =>
    shareRows(all, hidden).map((row, i) => (
      <ShareRow key={`${i} ${row.name}`} {...row} />
    ));
  const { qr, link } = data.bySource;
  return (
    <Columns
      gap={0}
      aside={
        <View style={wide ? null : styles.rest}>
          <Section name="What for">{rows(data.byCategory)}</Section>
          {data.byBranch && data.byBranch.length > 0 && (
            <Section name="Where">{rows(data.byBranch)}</Section>
          )}
          <Section
            name="How"
            foot={
              !data.byMethod && here.organisation.plan === 'free'
                ? 'Giving Pro also shows card and bank transfer.'
                : undefined
            }
          >
            {[
              ...rows([
                { name: 'QR code', ...qr },
                { name: 'Your link', ...link },
              ]),
              ...(data.byMethod
                ? rows([
                    { name: 'Card', ...data.byMethod.card },
                    { name: 'Bank transfer', ...data.byMethod.bank_transfer },
                  ])
                : []),
            ]}
          </Section>
        </View>
      }
    >
      <StretchCard name={name} steps={steps}>
        <Kept
          verb="Given"
          minor={data.totalMinor}
          line={`${giftCount(data.count)}, ${formatNaira(data.averageMinor)} on average`}
          bars={bars}
          period={by}
          name={name}
        />
      </StretchCard>
    </Columns>
  );
}

const styles = StyleSheet.create({ rest: { marginTop: 14 } });
