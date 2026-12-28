import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import type { DeveloperPlan, DeveloperUsage } from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import { planName } from '@/lib/developers/developer-words';
import {
  limitRows,
  liveMeters,
  testMeters,
  type Meter,
} from '@/lib/redesign-developers';
import { Card } from '~/ui/parts';
import { Button } from '~/ui/press';
import { BRAND, useTheme, useWide } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { Dev } from './frame';
import { Acts, Failed, More, Soft, useRead, Wait } from './parts';

const PLANS: DeveloperPlan[] = ['free', 'pro', 'business_pro'];
export const count = (n: number) => n.toLocaleString('en-NG');

export function Usage({ dev: { mode } }: { dev: Dev }) {
  const wide = useWide();
  const { value, reload } = useRead(
    useCallback(() => developerApi.usage(mode), [mode]),
  );
  if (value.kind === 'loading') return <Wait words="Loading your usage" />;
  if (value.kind === 'failed')
    return <Failed what="Your usage" onRetry={reload} />;
  const usage = value.data;
  const live = mode === 'live';
  return (
    <>
      <Card title={live ? `Now, on ${planName(usage.plan)}` : 'Now, in Test'}>
        <Soft on="card">
          {live
            ? `${count(usage.monthCalls)} calls this month.`
            : 'Test has its own limits, the same on every plan.'}
        </Soft>
        {(live ? liveMeters(usage) : testMeters(usage)).map((meter) => (
          <Bar key={meter.label} of={meter} />
        ))}
        {live && usage.plan === 'free' && (
          <Acts>
            <Button small kind="white" label="See Pro" href="/dashboard/pro" />
          </Acts>
        )}
      </Card>
      <Card>
        <More name="What each plan allows" open={wide}>
          <Limits usage={usage} />
        </More>
      </Card>
    </>
  );
}

const FILL = { '': BRAND.pale, near: '#ffd48a', full: '#ff9b93' } as const;

function Bar({ of: { label, used, cap, tone, note } }: { of: Meter }) {
  const t = useTheme();
  const part =
    used === null || cap <= 0
      ? 0
      : Math.min(100, Math.round((used / cap) * 100));
  const now = used === null ? 'Not known' : count(used);
  return (
    <View
      style={styles.bar}
      accessible
      accessibilityLabel={`${label}: ${now} of ${count(cap)}.${note ? ` ${note}` : ''}`}
    >
      <View style={styles.barTop}>
        <Txt kind="small" weight={600} color={t.cardInk} style={styles.name}>
          {label}
        </Txt>
        <Txt kind="small" weight={700} color={t.cardInk}>
          {now}
          <Txt kind="small" color={t.cardQuiet}>
            {` of ${count(cap)}`}
          </Txt>
        </Txt>
      </View>
      {used !== null && (
        <View style={styles.track}>
          <View
            style={[
              styles.fill,
              {
                width: `${used > 0 ? Math.max(part, 1.5) : 0}%`,
                backgroundColor: FILL[tone],
              },
            ]}
          />
        </View>
      )}
      {note && (
        <Txt kind="tiny" color={tone === 'full' ? '#ffb4ad' : t.cardQuiet}>
          {note}
        </Txt>
      )}
    </View>
  );
}

/** What each plan allows: each limit by itself, with the three plans under its name. */
function Limits({ usage }: { usage: DeveloperUsage }) {
  const t = useTheme();
  return (
    <>
      {limitRows.map(([name, label]) => (
        <View
          key={name}
          accessible
          accessibilityLabel={`${label}. ${PLANS.map(
            (plan) =>
              `${planName(plan)}${plan === usage.plan ? ', yours' : ''}: ${count(usage.plans[plan][name])}`,
          ).join('. ')}`}
          style={[styles.limit, { borderTopColor: t.cardLine }]}
        >
          <Txt kind="small" weight={600} color={t.cardInk}>
            {label}
          </Txt>
          <View style={styles.plans}>
            {PLANS.map((plan) => (
              <View key={plan} style={styles.plan}>
                <Txt kind="label" color={t.cardQuiet}>
                  {planName(plan)}
                </Txt>
                <Txt
                  kind="small"
                  weight={plan === usage.plan ? 800 : 500}
                  color={plan === usage.plan ? t.link : t.cardInk}
                >
                  {count(usage.plans[plan][name])}
                </Txt>
              </View>
            ))}
          </View>
        </View>
      ))}
      <Soft on="card" kind="small">
        {`In Test, every plan gets ${count(usage.testRequestsPerMinute)} calls a minute and ${count(usage.testWebhookEndpoints)} webhooks.`}
      </Soft>
    </>
  );
}

const styles = StyleSheet.create({
  bar: { marginTop: 16, gap: 6 },
  barTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
  },
  name: { flexShrink: 1 },
  track: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#ffffff24',
  },
  fill: { height: 8, borderRadius: 4 },
  limit: { paddingVertical: 12, borderTopWidth: 1, gap: 4 },
  plans: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  plan: { flexGrow: 1, flexBasis: 90 },
});
