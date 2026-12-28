import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { MyBusinessRoles } from '@tipme/contracts';
import { PRO_GRACE_DAYS } from '@tipme/domain';
import { businessProPrice } from '@/lib/api-client';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import { PRO } from '@/lib/dashboard-nav';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import { businessCardAction, struckOldPrice } from '@/lib/poster-settings';
import { chargedOn, keptOf } from '@/lib/redesign-pro';
import { onFreeAgain, sideBySide } from '@/lib/redesign-settings';
import { STANDARD_TIP_AMOUNTS } from '@/lib/tip-amounts';
import { sells, useStorePrice } from '~/pro/buying';
import { planWords } from '~/pro/words';
import { Bones, Columns, Pair, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useBigWords, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Acts, Lead, Price, SetRow, Soft, Under, Words } from './parts';
import { ManageStore, PlanNotices, type Plan } from './plan-notices';

// Not ₦5,000: that is what Pro costs, and the page must never look like it holds a typed-in price.
const SAMPLE_TIP_MINOR = 1_000_000;
const naira = STANDARD_TIP_AMOUNTS.presetsMinor.map((minor) =>
  formatNaira(minor),
);
const amounts = `${naira.slice(0, -1).join(', ')} and ${naira.at(-1)}`;

/** The plan now, what the other one has, and a business. Every request is useProPlan()'s. */
export function SettingsPlan({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState<'stop' | 'free' | null>(null);
  const { pro, price, load } = plan;
  const selling = sells(plan) !== null;
  const { price: storePrice } = useStorePrice(selling);
  // Bought on another screen (pro/buying.ts says so).
  useEffect(() => {
    const back = () => void load();
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [load]);
  const rates =
    plan.planFeeRead.state === 'read' ? plan.planFeeRead.fees : null;
  const close = () => {
    setOpen(null);
    plan.clearProblem();
  };
  if (!pro)
    return plan.loadFailed ? (
      <Panel title="We couldn’t load your plan">
        <Soft>Nothing about it has changed.</Soft>
        <Acts>
          <Button label="Try again" full onPress={() => void load()} />
        </Acts>
      </Panel>
    ) : (
      <Panel>
        <Bones on="sheet" heights={[26, 48, 56]} label="Loading your plan" />
      </Panel>
    );
  const words = planWords(pro, {
    grace: plan.grace,
    // What the saved card pays, on the website's own plan.
    price: price && formatNaira(price.amountMinor),
  });
  const month = pro.current;
  const sides = sideBySide({
    price: storePrice?.shown ?? null,
    rates,
    kept: rates && {
      label: `You keep, on ${formatNaira(SAMPLE_TIP_MINOR)}`,
      free: formatNaira(keptOf(SAMPLE_TIP_MINOR, rates.freePercent)),
      pro: formatNaira(keptOf(SAMPLE_TIP_MINOR, rates.proPercent)),
    },
  });
  return (
    <>
      <PlanNotices plan={plan} />
      <Columns>
        <Panel title={plan.onPro ? words.title : 'You’re on Free'}>
          {plan.onPro ? (
            <>
              {words.body !== '' && (
                <Soft>
                  <Words of={words.body} />
                </Soft>
              )}
              <Acts>
                {selling && (
                  <Button
                    label="See what Pro gives"
                    kind="purple"
                    full
                    href={PRO}
                  />
                )}
                <ManageStore plan={plan} />
                {plan.renewOn && (
                  <Button
                    label="Turn off auto-renew"
                    kind="quiet"
                    full
                    onPress={() => setOpen('stop')}
                  />
                )}
              </Acts>
              {month && pro.source !== 'staff' && !plan.inStore && (
                <View style={styles.after}>
                  <SetRow
                    title="Go back to Free"
                    now="You keep Pro until the day you’ve paid for"
                    onPress={() => setOpen('free')}
                  />
                </View>
              )}
            </>
          ) : (
            <>
              <Soft>
                {`${rates ? `TipMe keeps ${rates.freePercent}% of each tip. ` : ''}There’s nothing to pay each month.`}
              </Soft>
              {selling && (
                <Acts>
                  <Button
                    label="See what Pro gives"
                    kind="purple"
                    full
                    href={PRO}
                  />
                </Acts>
              )}
            </>
          )}
        </Panel>
        <Panel title="Side by side">
          <Sides rows={sides} />
          <Acts>
            <Button label="Everything in Pro" kind="quiet" full href={PRO} />
          </Acts>
        </Panel>
      </Columns>
      <Business />
      {month && (
        <>
          <Sheet
            open={open === 'stop'}
            title="Turn off auto-renew?"
            busy={plan.busy}
            onClose={close}
            testID="stop-sheet"
          >
            <Soft>
              {`Your card won’t be charged on ${chargedOn(month.endsAt)}. You keep Pro until ${dateOf(month.endsAt)}, and we’ll remind you before then.`}
            </Soft>
            <Acts>
              <Button
                label="Turn it off"
                full
                busy={plan.busy}
                onPress={async () => {
                  if (plan.busy) return;
                  await plan.stopRenewing();
                  // The notice above the plan says whether it worked.
                  close();
                }}
              />
              <Button
                label="Keep it on"
                kind="quiet"
                full
                disabled={plan.busy}
                onPress={close}
              />
            </Acts>
          </Sheet>
          <Sheet
            open={open === 'free'}
            title="Going back to Free"
            onClose={close}
            testID="free-sheet"
          >
            <Lead>
              {plan.renewOn
                ? 'Turn off auto-renew, and that’s it.'
                : 'There’s nothing to do.'}
            </Lead>
            <Soft>
              {plan.grace
                ? `Your month ended on ${dateOf(month.endsAt)}. Your page moves to Free by itself after ${dateOf(month.graceEndsAt)}.`
                : `You’ve paid until ${dateOf((pro.next ?? month).endsAt)}. You keep all of Pro until then. After that you have ${PRO_GRACE_DAYS} more days, and then your page moves to Free by itself. It can’t end sooner, so you never lose days you paid for.`}
            </Soft>
            <Under>What changes on that day</Under>
            {onFreeAgain({ rates, amounts }).map((row, i) => (
              <Pair key={row.what} label={row.what} first={i === 0}>
                <Words of={row.then} />
              </Pair>
            ))}
            <Soft>
              Nothing is deleted. It all comes back if you return to Pro.
            </Soft>
            <Acts>
              {plan.renewOn ? (
                <Button
                  label="Turn off auto-renew"
                  full
                  onPress={() => setOpen('stop')}
                />
              ) : (
                <Button label="OK" full onPress={close} />
              )}
            </Acts>
          </Sheet>
        </>
      )}
    </>
  );
}

/** Free and Pro, line by line. At a very large text size the two answers go under what they answer. */
function Sides({
  rows,
}: {
  rows: readonly { what: string; free: string; pro: string }[];
}) {
  const t = useTheme();
  const under = useBigWords();
  return (
    <View style={styles.sides}>
      {!under && (
        <View style={styles.side} accessibilityElementsHidden>
          <View style={styles.what} />
          {['Free', 'Pro'].map((name) => (
            <Txt
              key={name}
              kind="small"
              weight={700}
              color={t.sheetInk}
              style={styles.cell}
            >
              {name}
            </Txt>
          ))}
        </View>
      )}
      {rows.map((row) => (
        <View
          key={row.what}
          accessible
          accessibilityLabel={`${row.what}. Free: ${row.free}. Pro: ${row.pro}`}
          style={[
            styles.side,
            under && styles.under,
            { borderTopWidth: 1, borderTopColor: t.sheetLine },
          ]}
        >
          <Txt
            kind="small"
            color={t.sheetQuiet}
            style={under ? null : styles.what}
          >
            <Words of={row.what} />
          </Txt>
          {(
            [
              ['Free', row.free],
              ['Pro', row.pro],
            ] as const
          ).map(([name, value]) => (
            <Txt
              key={name}
              kind="small"
              weight={700}
              color={t.sheetInk}
              style={under ? null : styles.cell}
            >
              {under && `${name}: `}
              <Words of={value} />
            </Txt>
          ))}
        </View>
      ))}
    </View>
  );
}

/** A business: only while TipMe for businesses is on, at the server's price. */
function Business() {
  const [roles, setRoles] = useState<MyBusinessRoles | null>(null);
  const [price, setPrice] = useState<{
    now: string;
    was: string | null;
  } | null>(null);
  useEffect(() => {
    let current = true;
    void loadBusinessRoles().then((read) => {
      if (current) setRoles(read);
    });
    void businessProPrice().then((result) => {
      if (!current || !result.ok) return;
      const { amountMinor, oldAmountMinor } = result.data;
      setPrice({
        now: amountMinor,
        was: struckOldPrice(amountMinor, oldAmountMinor),
      });
    });
    return () => {
      current = false;
    };
  }, []);
  const action = businessCardAction(roles);
  if (!action) return null;
  return (
    <Panel title="Business">
      <Soft>
        One QR code for each place, and tips reach your staff. Free to create.
        {price && (
          <>
            {' Business Pro is '}
            <Price minor={price.now} />
            {price.was && (
              <>
                {', was '}
                <Price minor={price.was} />
                {','}
              </>
            )}
            {' a month.'}
          </>
        )}
      </Soft>
      <Acts>
        <Button
          label={action === 'apply' ? 'Add my business' : 'Open my business'}
          kind="quiet"
          small
          href={
            action === 'apply'
              ? '/dashboard/business/apply'
              : '/dashboard/business'
          }
        />
      </Acts>
    </Panel>
  );
}

const styles = StyleSheet.create({
  after: { marginTop: 14 },
  sides: { marginTop: 10 },
  side: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingVertical: 8,
  },
  under: { flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  what: { flex: 1.6 },
  cell: { flex: 1 },
});
