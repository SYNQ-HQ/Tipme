import { StyleSheet, View } from 'react-native';
import type { PlanSlip } from '@/lib/business/pro-plan';
import { longDateOf } from '@/lib/lagos-time';
import { freeLine } from '@/lib/redesign-business';
import { Icon } from '~/ui/icon';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Priced } from './parts';
import { inBusiness, type InBusiness } from './place';
import { FAILED, useRun } from './sheets';
import { askFirst } from './team-pages';
import type { PlanModel } from './use-plan';

// Said by the frame, by the page itself, or by the notice on the business's Home.
const SAID_ELSEWHERE = ['offline', 'grace', 'closed', 'paused', 'unverified'];

export const planName = (plan: string) =>
  plan === 'pro' ? 'Business Pro' : 'Free';

/** Free or Business Pro, how much of it is used, and stopping its renewals. The app doesn't sell it. */
export const Plan = inBusiness('Plan', Drawn);

function Drawn(here: InBusiness) {
  const { plan } = here;
  if (plan?.pro && plan.view)
    return <APlan here={here} model={plan} pro={plan.pro} view={plan.view} />;
  return (
    <Screen title="Plan" small>
      {plan && plan.read !== 'loading' ? (
        <LoadFailed onRetry={async () => plan.retry()} />
      ) : (
        <Section>
          <RowBones rows={2} label="Loading your plan" />
        </Section>
      )}
    </Screen>
  );
}

function APlan({
  here: { business, owner, staff },
  model,
  pro,
  view,
}: {
  here: InBusiness;
  model: PlanModel;
  pro: NonNullable<PlanModel['pro']>;
  view: NonNullable<PlanModel['view']>;
}) {
  const t = useTheme();
  const { busy, problem, go } = useRun();
  const onPro = pro.plan === 'pro';
  const free = business.freeLimits;
  const after = onPro ? freeLine(free, staff.members?.length ?? null) : null;
  const until = model.graceEndsAt ?? pro.next?.endsAt ?? pro.current?.endsAt;
  const renews = view.acts.some((act) => act.kind === 'stop-renewing');
  // Free's limits, once they are on, are about who takes tips, not who is on the team.
  const used =
    free?.applies && free.overLimit
      ? [
          ['People taking tips', free.memberIds.length, free.staffLimit],
          ['Places taking tips', free.locationId ? 1 : 0, free.locationLimit],
        ]
      : [
          ['People', pro.usage.staff.used, pro.usage.staff.limit],
          ['Places', pro.usage.locations.used, pro.usage.locations.limit],
        ];
  const over = used.some(
    ([, has, limit]) => (has as number) > (limit as number),
  );
  const foot = [
    onPro && !pro.autoRenew.on && 'It doesn’t renew by itself.',
    onPro && !pro.autoRenew.on && after,
    over && 'That’s more than your plan has room for, so you can’t add any.',
    !owner &&
      (pro.ownerName
        ? `Only the owner, ${pro.ownerName}, can change this.`
        : 'Only an owner can change this.'),
  ]
    .filter(Boolean)
    .join(' ');
  const stop = () =>
    askFirst(
      'Stop renewing?',
      `${until ? `You keep Business Pro until ${longDateOf(until)}. ` : ''}${after ?? 'After that you go back to Free.'}`,
      'Stop renewing',
      () =>
        void go(async () => {
          if (!(await model.stopRenewing())) return FAILED;
          say('It won’t renew by itself');
        }),
      'Keep it on',
    );
  return (
    <Screen
      title="Plan"
      small
      testID="business-plan"
      reads={[{ reload: async () => model.retry() }]}
    >
      <View style={styles.top}>
        <Icon name="star" size={40} color={t.link} />
        <Txt kind="lead" color={t.ink} center accessibilityRole="header">
          {planName(pro.plan)}
        </Txt>
        <Txt kind="small" color={t.cardQuiet} center>
          {onPro
            ? until && `Until ${longDateOf(until)}`
            : 'For one place and a small team'}
        </Txt>
      </View>
      {view.slips
        .filter((slip) => !SAID_ELSEWHERE.includes(slip.id))
        .map((slip) => (
          <PlanNotice key={slip.id} slip={slip} model={model} />
        ))}
      <Section foot={foot && <Priced of={foot} />} testID="plan-usage">
        {used.map(([label, has, limit]) => (
          <ValueRow key={label} label={label as string}>
            {`${has} of ${limit}`}
          </ValueRow>
        ))}
      </Section>
      {owner && onPro && renews && (
        <Section foot={problem || 'It renews by itself.'} bad={problem !== ''}>
          <ListRow
            title="Stop renewing"
            ink="bad"
            busy={busy}
            disabled={!model.online}
            onPress={stop}
          />
        </Section>
      )}
    </Screen>
  );
}

function PlanNotice({ slip, model }: { slip: PlanSlip; model: PlanModel }) {
  // Its other words ask for a payment, which the app doesn't take.
  const body =
    slip.id === 'refused' ? 'We won’t try it again for this month.' : slip.body;
  const act = slip.acts[0];
  return (
    <Notice
      title={slip.title}
      body={body ?? ''}
      action={act && { label: act.label, onPress: model.checkAgain }}
    />
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 2, marginTop: 12, marginBottom: 20 },
});
