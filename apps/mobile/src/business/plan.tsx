import { useEffect, useEffectEvent, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { BusinessDetail } from '@tipme/contracts';
import { useStaff } from '@/components/dashboard-poster/business/use-business-poster';
import { ASK_FOR_BUSINESS_PRO } from '@/lib/business/pro-api';
import type { PlanSlip } from '@/lib/business/pro-plan';
import { formatNaira } from '@/lib/demo-amount';
import { longDateOf } from '@/lib/lagos-time';
import { freeLine } from '@/lib/redesign-business';
import { Quiet } from '~/withdraw/parts';
import { Icon } from '~/ui/icon';
import { Card, LoadFailed, Panel, Problem, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { usePull } from './again';
import type { PartProps } from './page';
import { Acts, PanelBones, Priced } from './parts';
import { Ask, FAILED, Flow, SheetActs, Step } from './sheets';
import { usePlan, type PlanModel } from './use-plan';

// Said by the frame, by the card itself, or by the notice on the business's own page.
const SAID_ELSEWHERE = ['offline', 'grace', 'closed', 'paused', 'unverified'];

/** Free or Business Pro, how much of it is used, and buying or stopping it. */
export function PlanScreen({ business, page }: PartProps) {
  const t = useTheme();
  const model = usePlan(business, page.refresh);
  const { members } = useStaff(business);
  const [sheet, setSheet] = useState<'buy' | 'stop' | null>(null);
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
      ? `Pay by ${longDateOf(model.graceEndsAt)} to keep it.${after ? ` ${after}` : ''}`
      : onPro
        ? `${words}${after && !pro.autoRenew.on ? ` ${after}` : ''}`
        : pro.lapsedAt
          ? words
          : 'For one place and a small team.';
  const renews = view.acts.some((act) => act.kind === 'stop-renewing');
  const slips = view.slips.filter((slip) => !SAID_ELSEWHERE.includes(slip.id));
  const waiting =
    slips.some((slip) => ['pending', 'gave-up'].includes(slip.id)) ||
    pro.paymentUnderReview;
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
  const close = () => {
    model.clearProblem();
    setSheet(null);
  };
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
        {owner && onPro && (model.canBuy || renews) && (
          <Acts>
            {model.canBuy && (
              <Button
                label={view.acts.find((act) => act.kind === 'buy')!.label}
                kind="white"
                small
                disabled={!online}
                onPress={() => setSheet('buy')}
              />
            )}
            {renews && (
              <Button
                label="Stop renewing"
                kind="card"
                small
                disabled={!online}
                onPress={() => setSheet('stop')}
              />
            )}
          </Acts>
        )}
        <View style={styles.usage} testID="plan-usage">
          {usage.map((one) => (
            <Used key={one.label} {...one} />
          ))}
        </View>
      </Card>
      {owner && !onPro && !waiting && model.buying && (
        <Panel title="Business Pro">
          {pro.price && (
            <Txt kind="big" color={t.sheetInk} style={{ marginTop: 6 }}>
              <Priced of={formatNaira(pro.price.amountMinor)} />
              <Txt kind="small" color={t.sheetQuiet}>
                {' a month'}
              </Txt>
              {view.big.kind === 'price' && view.big.oldAmountMinor && (
                <Txt
                  kind="small"
                  color={t.sheetQuiet}
                  accessibilityLabel={`It was ${formatNaira(view.big.oldAmountMinor)}`}
                  style={{ textDecorationLine: 'line-through' }}
                >
                  {'  '}
                  <Priced of={formatNaira(view.big.oldAmountMinor)} />
                </Txt>
              )}
            </Txt>
          )}
          {free?.applies && free.overLimit && (
            <Quiet>
              Renew and all your staff can take tips again straight away.
            </Quiet>
          )}
          <View style={styles.perks}>
            {view.stamps?.map((stamp, i) => (
              <View
                key={stamp.title}
                accessible
                style={[
                  styles.perk,
                  i > 0 && { borderTopWidth: 1, borderTopColor: t.sheetLine },
                ]}
              >
                <Icon name="check" color={t.sheetLink} />
                <View style={{ flex: 1 }}>
                  <Txt weight={700} color={t.sheetInk}>
                    {stamp.title}
                  </Txt>
                  <Txt kind="tiny" color={t.sheetQuiet}>
                    {stamp.line}
                  </Txt>
                </View>
              </View>
            ))}
          </View>
          {model.canBuy ? (
            <Button
              label={pro.lapsedAt ? 'Renew Business Pro' : 'Get Business Pro'}
              kind="purple"
              full
              disabled={!online}
              onPress={() => setSheet('buy')}
            />
          ) : view.acts.some((act) => act.kind === 'ask') ? (
            <Button
              label="Ask for Business Pro"
              kind="purple"
              full
              href={ASK_FOR_BUSINESS_PRO}
            />
          ) : (
            <Quiet>
              {business.status === 'suspended'
                ? 'You can buy it once the business is back on.'
                : `You can buy it once TipMe verifies ${business.name}.`}
            </Quiet>
          )}
        </Panel>
      )}
      <Flow
        onClose={close}
        step={
          sheet === 'buy' ? (
            <Buy key="buy" business={business} model={model} onBack={close} />
          ) : sheet === 'stop' ? (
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
          You can’t add more until you renew.
        </Txt>
      )}
    </View>
  );
}

function PlanNotice({ slip, model }: { slip: PlanSlip; model: PlanModel }) {
  const { resumeHref } = model;
  return (
    <Panel title={slip.title} testID={`plan-${slip.id}`}>
      {slip.body && (
        <Quiet>
          <Priced of={slip.body} />
        </Quiet>
      )}
      {slip.acts.length > 0 && (
        <Acts>
          {slip.acts.map(({ kind, label }) =>
            kind === 'continue' && resumeHref ? (
              <Button
                key={kind}
                label={label}
                kind="purple"
                small
                onPress={() => window.location.assign(resumeHref)}
              />
            ) : (
              <Button
                key={kind}
                label={label}
                kind="quiet"
                small
                onPress={model.checkAgain}
              />
            ),
          )}
        </Acts>
      )}
    </Panel>
  );
}

/** One month of Business Pro. The payment itself is on the payment page, in the phone's browser. */
export function Buy({
  business,
  model,
  onBack,
}: {
  business: BusinessDetail;
  model: PlanModel;
  /** Back from the payment page: the plan says how it went, never this. */
  onBack: () => void;
}) {
  const t = useTheme();
  const [renew, setRenew] = useState(false);
  const { pro, busy, online } = model;
  const back = useEffectEvent(onBack);
  useEffect(() => {
    const returned = () => back();
    window.addEventListener('pageshow', returned);
    return () => window.removeEventListener('pageshow', returned);
  }, []);
  const price = pro?.price;
  if (!price) return null;
  const offered = pro.autoRenew.available.card;
  return (
    <Step title="Business Pro" busy={busy}>
      <Quiet>{`One month for ${business.name}`}</Quiet>
      <Txt kind="big" color={t.sheetInk} style={{ marginVertical: 6 }}>
        <Priced of={formatNaira(price.amountMinor)} />
      </Txt>
      {offered && (
        <SwitchRow
          on="sheet"
          first
          label="Renew each month"
          small="If you pay by card, it’s charged a day before your month ends. You can stop any time."
          value={renew}
          disabled={busy}
          onChange={setRenew}
        />
      )}
      <Problem>{model.problem}</Problem>
      <SheetActs
        main={
          !online
            ? 'Pay when you’re back online'
            : busy
              ? 'Taking you to payment…'
              : 'Pay with card or bank transfer'
        }
        busy={busy}
        disabled={!online || !model.canBuy}
        onMain={() => void model.buy(price.amountMinor, renew && offered)}
      />
    </Step>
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
  perks: { marginTop: 6, marginBottom: 14 },
  perk: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
});
