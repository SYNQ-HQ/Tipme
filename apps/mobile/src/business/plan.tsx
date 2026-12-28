import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useStaff } from '@/components/dashboard-poster/business/use-business-poster';
import type { PlanSlip } from '@/lib/business/pro-plan';
import { longDateOf } from '@/lib/lagos-time';
import { freeLine } from '@/lib/redesign-business';
import { Quiet } from '~/withdraw/parts';
import { Card, LoadFailed, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { usePull } from './again';
import type { PartProps } from './page';
import { Acts, PanelBones, Priced } from './parts';
import { Ask, FAILED, Flow } from './sheets';
import { usePlan, type PlanModel } from './use-plan';

// Said by the frame, by the card itself, or by the notice on the business's own page.
const SAID_ELSEWHERE = ['offline', 'grace', 'closed', 'paused', 'unverified'];

/** Free or Business Pro, how much of it is used, and stopping its renewals. The app doesn't sell it. */
export function PlanScreen({ business, page }: PartProps) {
  const t = useTheme();
  const model = usePlan(business, page.refresh);
  const { members } = useStaff(business);
  const [sheet, setSheet] = useState(false);
  usePull(model.retry);
  const { pro, view, online } = model;
  if (!pro || !view)
    return model.read === 'loading' ? (
      <PanelBones label="Loading your plan" heights={[32, 20, 120]} />
    ) : (
      <LoadFailed onRetry={async () => model.retry()} />
    );
  const owner = business.you.role === 'owner';
  const onPro = pro.plan === 'pro';
  const free = business.freeLimits;
  const words = view.say.map((part) => part.text).join('');
  const after = onPro ? freeLine(free, members?.length ?? null) : null;
  const paidUntil = pro.next?.endsAt ?? pro.current?.endsAt ?? null;
  const line = !owner
    ? pro.ownerName
      ? `Only the owner, ${pro.ownerName}, can change this.`
      : 'Only an owner can change this.'
    : model.graceEndsAt
      ? `Its month has ended. You keep it until ${longDateOf(model.graceEndsAt)}.${after ? ` ${after}` : ''}`
      : onPro
        ? `${words}${after && !pro.autoRenew.on ? ` ${after}` : ''}`
        : pro.lapsedAt
          ? words
          : 'For one place and a small team.';
  const renews = view.acts.some((act) => act.kind === 'stop-renewing');
  const slips = view.slips.filter((slip) => !SAID_ELSEWHERE.includes(slip.id));
  // Free's limits, once they are on, are about who takes tips, not who is on the team.
  const usage =
    free?.applies && free.overLimit
      ? [
          {
            label: 'Staff taking tips',
            used: free.memberIds.length,
            limit: free.staffLimit,
          },
          {
            label: 'Places taking tips',
            used: free.locationId ? 1 : 0,
            limit: free.locationLimit,
          },
        ]
      : [
          { label: 'Staff, with invitations', ...pro.usage.staff },
          { label: 'Places', ...pro.usage.locations },
        ];
  const close = () => setSheet(false);
  return (
    <>
      {slips.map((slip) => (
        <PlanNotice key={slip.id} slip={slip} model={model} />
      ))}
      <Card label="Your plan now">
        <Txt kind="lead" color={t.cardInk}>
          {onPro ? 'Business Pro' : 'Free'}
        </Txt>
        <Txt color={t.cardQuiet} style={{ marginTop: 4 }}>
          <Priced of={line} />
        </Txt>
        {owner && onPro && renews && (
          <Acts>
            <Button
              label="Stop renewing"
              kind="card"
              small
              disabled={!online}
              onPress={() => setSheet(true)}
            />
          </Acts>
        )}
        <View style={styles.usage} testID="plan-usage">
          {usage.map((one) => (
            <Used key={one.label} {...one} />
          ))}
        </View>
      </Card>
      <Flow
        onClose={close}
        step={
          sheet ? (
            <Ask
              key="stop"
              title="Stop renewing?"
              words={`${paidUntil ? `You keep Business Pro until ${longDateOf(paidUntil)}. ` : ''}${after ?? 'After that you go back to Free.'}`}
              yes="Stop renewing"
              no="Keep it on"
              onClose={close}
              run={async () => {
                if (!(await model.stopRenewing())) return FAILED;
                close();
                say('It won’t renew by itself');
              }}
            />
          ) : null
        }
      />
    </>
  );
}

function Used({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number;
}) {
  const t = useTheme();
  return (
    <View accessible>
      <View style={styles.usedTop}>
        <Txt kind="small" weight={600} color={t.cardInk} style={{ flex: 1 }}>
          {label}
        </Txt>
        <Txt kind="small" weight={700} color={t.cardInk}>
          {used}{' '}
          <Txt kind="tiny" color={t.cardQuiet}>
            {`of ${limit}`}
          </Txt>
        </Txt>
      </View>
      <View style={styles.track}>
        <View
          style={[
            styles.filled,
            { width: `${Math.min(100, (used / limit) * 100)}%` },
          ]}
        />
      </View>
      {used > limit && (
        <Txt kind="tiny" weight={600} color="#ffd48a" style={{ marginTop: 6 }}>
          That’s more than your plan has room for, so you can’t add any.
        </Txt>
      )}
    </View>
  );
}

function PlanNotice({ slip, model }: { slip: PlanSlip; model: PlanModel }) {
  // Its other words ask for a payment, which the app doesn't take.
  const body =
    slip.id === 'refused' ? 'We won’t try it again for this month.' : slip.body;
  return (
    <Panel title={slip.title} testID={`plan-${slip.id}`}>
      {body && (
        <Quiet>
          <Priced of={body} />
        </Quiet>
      )}
      {slip.acts.length > 0 && (
        <Acts>
          {slip.acts.map(({ kind, label }) => (
            <Button
              key={kind}
              label={label}
              kind="quiet"
              small
              onPress={model.checkAgain}
            />
          ))}
        </Acts>
      )}
    </Panel>
  );
}

const styles = StyleSheet.create({
  usage: { gap: 18, marginTop: 18 },
  usedTop: { flexDirection: 'row', gap: 12 },
  track: {
    height: 8,
    marginTop: 8,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#ffffff24',
  },
  filled: { height: 8, borderRadius: 4, backgroundColor: BRAND.pale },
});
