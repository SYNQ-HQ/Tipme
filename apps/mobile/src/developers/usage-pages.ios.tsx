import { useCallback, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  ApiKeyMode,
  DeveloperPlan,
  DeveloperUsage,
} from '@tipme/contracts';
import { developerApi, developerAppsApi } from '@/lib/developers/developer-api';
import { planName } from '@/lib/developers/developer-words';
import {
  limitRows,
  liveMeters,
  testMeters,
  type Meter,
} from '@/lib/redesign-developers';
import { Group, ListRow, Section } from '~/ui/list';
import { Screen } from '~/ui/screen';
import { useBigWords, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { count } from './count';
import { DevPlace, notYet, type DevHere } from './open';
import { useRead } from './parts';
import { devPlace } from './places';

const useUsage = (mode: ApiKeyMode) =>
  useRead(useCallback(() => developerApi.usage(mode), [mode]));

/** The website's names, under what they are all about. */
const SHORT: Record<string, string> = {
  'Calls a minute': 'A minute',
  'Calls a day from your server': 'A day, from your server',
  'Calls a day from websites': 'A day, from websites',
  'Live secret keys': 'Secret keys',
  'Live website keys': 'Website keys',
  'Live webhooks': 'Webhooks',
  'Test webhooks': 'Webhooks',
};

/** How much of what is allowed is used. */
export const UsagePage = () => (
  <DevPlace title="Usage">
    {(dev) => <Usage key={dev.mode} dev={dev} />}
  </DevPlace>
);

const Used = ({ of: { label, used, cap, tone, note } }: { of: Meter }) => (
  <ListRow
    title={SHORT[label] ?? label}
    small={note ?? undefined}
    strong={tone !== ''}
    value={`${used === null ? 'Not known' : count(used)} of ${count(cap)}`}
  />
);

function Usage({ dev: { mode, overview, reads } }: { dev: DevHere }) {
  const read = useUsage(mode);
  const usage = read.value.kind === 'ok' ? read.value.data : null;
  if (!usage)
    return (
      <Screen title="Usage" small middle={read.value.kind === 'failed'}>
        {notYet(read, 'Loading your usage')}
      </Screen>
    );
  const live = mode === 'live';
  const meters = live ? liveMeters(usage) : testMeters(usage);
  const own = (one: Meter) => /^(Live|Test) /.test(one.label);
  return (
    <Screen title="Usage" small reads={reads} testID="developers-usage">
      <Section
        name="Calls"
        foot={
          live
            ? `${count(usage.monthCalls)} calls this month.`
            : 'The same on every plan.'
        }
      >
        {meters
          .filter((one) => !own(one))
          .map((one) => (
            <Used key={one.label} of={one} />
          ))}
      </Section>
      <Section name={live ? 'Live' : 'Test'}>
        {[
          ...meters.filter(own).map((one) => <Used key={one.label} of={one} />),
          live && overview.oauthApps && <AppsUsed key="apps" usage={usage} />,
        ].filter(Boolean)}
      </Section>
      <Section>
        {[
          <ListRow
            key="plans"
            title="What each plan allows"
            href={devPlace.plans}
          />,
          live && usage.plan === 'free' && (
            <ListRow
              key="pro"
              title="See Pro"
              ink="link"
              href="/dashboard/pro"
            />
          ),
        ].filter(Boolean)}
      </Section>
    </Screen>
  );
}

function AppsUsed({ usage }: { usage: DeveloperUsage }) {
  const { value } = useRead(useCallback(() => developerAppsApi.list(), []));
  return (
    <Used
      of={{
        label: 'Apps',
        used: value.kind === 'ok' ? value.data.apps.length : null,
        cap: usage.plans[usage.plan].oauth_apps,
        tone: '',
        note: null,
      }}
    />
  );
}

const PLANS: DeveloperPlan[] = ['free', 'pro', 'business_pro'];
/** Three names over three narrow columns. */
const COLUMN = { free: 'Free', pro: 'Pro', business_pro: 'Business' } as const;

/** What each plan allows, side by side; one under another when the phone's words are large. */
export const PlansPage = () => (
  <DevPlace title="What plans allow" rows={6}>
    {(dev) => <Plans dev={dev} />}
  </DevPlace>
);

function Plans({ dev: { mode, reads } }: { dev: DevHere }) {
  const read = useUsage(mode);
  const usage = read.value.kind === 'ok' ? read.value.data : null;
  return (
    <Screen
      title="What plans allow"
      small
      reads={reads}
      middle={read.value.kind === 'failed'}
    >
      {usage ? <Table usage={usage} /> : notYet(read, 'Loading the plans', 6)}
    </Screen>
  );
}

function Table({ usage }: { usage: DeveloperUsage }) {
  const t = useTheme();
  const big = useBigWords();
  const cell = (plan: DeveloperPlan, inside: ReactNode) => (
    <View key={plan} style={big ? styles.line : styles.cell}>
      {inside}
    </View>
  );
  return (
    <Section
      bare
      foot={`In Test, every plan gets ${count(usage.testRequestsPerMinute)} calls a minute and ${count(usage.testWebhookEndpoints)} webhooks.`}
    >
      <Group>
        {[
          !big && (
            <View
              key="plans"
              style={styles.row}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <View style={styles.name} />
              {PLANS.map((plan) =>
                cell(
                  plan,
                  <Txt
                    kind="small"
                    weight={600}
                    color={plan === usage.plan ? t.link : t.cardInk}
                  >
                    {COLUMN[plan]}
                  </Txt>,
                ),
              )}
            </View>
          ),
          ...limitRows.map(([name, label]) => (
            <View
              key={name}
              accessible
              accessibilityLabel={`${label}. ${PLANS.map(
                (plan) =>
                  `${planName(plan)}${plan === usage.plan ? ', yours' : ''}: ${count(usage.plans[plan][name])}`,
              ).join('. ')}`}
              style={big ? styles.tall : styles.row}
            >
              <Txt
                kind="small"
                color={t.cardInk}
                style={big ? null : styles.name}
              >
                {label}
              </Txt>
              {PLANS.map((plan) =>
                cell(
                  plan,
                  <>
                    {big && (
                      <Txt kind="small" color={t.cardQuiet}>
                        {COLUMN[plan]}
                      </Txt>
                    )}
                    <Txt
                      kind="small"
                      weight={plan === usage.plan ? 600 : undefined}
                      color={plan === usage.plan ? t.link : t.cardInk}
                    >
                      {count(usage.plans[plan][name])}
                    </Txt>
                  </>,
                ),
              )}
            </View>
          )),
        ].filter(Boolean)}
      </Group>
    </Section>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  tall: { paddingHorizontal: 16, paddingVertical: 12, gap: 4 },
  name: { flex: 1.5 },
  cell: { flex: 1, alignItems: 'flex-end' },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
});
