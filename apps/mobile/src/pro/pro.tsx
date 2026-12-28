import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { STUDIO_FREE_STYLES, STUDIO_STYLE_IDS } from '@tipme/contracts';
import { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { useStudioOn } from '@/components/dashboard-poster/lower/use-studio-on';
import { useLiveEvents } from '@/components/live/live-provider';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import { ASK_FOR_PRO, PLAN_HREF } from '@/lib/pro-buy';
import {
  IF_YOU_STOP,
  keptOf,
  onProWords,
  paysForItselfMinor,
  payWords,
  PRO_LIST,
  type ProItem,
} from '@/lib/redesign-pro';
import { PlainTag } from '~/help/plain-tag';
import { MonthRow } from '~/home/look-back-rows';
import { Fresh, Price, Words } from '~/settings/parts';
import { PaySheet } from '~/settings/pay-sheet';
import { canPay, PlanNotices, type Plan } from '~/settings/plan-notices';
import { Heart } from '~/ui/heart';
import { Money } from '~/ui/money';
import {
  Bones,
  Card,
  Columns,
  LoadFailed,
  Notice,
  Panel,
  Row,
  Stack,
} from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, RADIUS, useBigWords, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { PRO_BUYING } from './buying';

const PRO_SIGNALS = ['pro.changed', 'profile.changed'] as const;
/** The tip the two rates are shown on. */
// Not ₦5,000: that is what Pro costs, and the page must never look like it holds a typed-in price.
const SAMPLE_TIP_MINOR = 1_000_000;

/**
 * TipMe Pro: what it costs and gives, when it pays for itself, and paying for it. The plan and the
 * payments are useProPlan()'s, and the sheet and notices are Settings' own, so paying has one path.
 */
export function Pro() {
  const plan = useProPlan();
  const [paying, setPaying] = useState(false);
  const studioOn = useStudioOn(plan.pro?.plan);
  const { pro, price, onPro, checkAgain, load } = plan;
  useLiveEvents(PRO_SIGNALS, load, { resync: false });
  // Back from the payment's page (buying.ts says so): follow what was started, as a new visit does.
  useEffect(() => {
    const back = () => {
      checkAgain();
      void load();
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [checkAgain, load]);

  if (!pro)
    return (
      <Screen title="TipMe Pro" reads={[{ reload: load }]}>
        {plan.loadFailed ? (
          <LoadFailed
            title="We couldn’t load your plan"
            body="Nothing about it has changed."
            onRetry={load}
          />
        ) : (
          <Panel>
            <Bones on="sheet" label="Loading Pro" heights={[26, 56, 90, 56]} />
          </Panel>
        )}
      </Screen>
    );

  const rates =
    plan.planFeeRead.state === 'read' ? plan.planFeeRead.fees : null;
  const pay = canPay(plan) ? () => setPaying(true) : undefined;
  // Joined just now, from the server's own reading of the payment: the one place the heart is glad here.
  const joined = plan.followed?.kind === 'paid' && onPro && !pro.next;
  const even =
    price && rates ? paysForItselfMinor(price.amountMinor, rates) : null;
  return (
    <>
      <Screen title="TipMe Pro" reads={[{ reload: load }]}>
        <Stack>
          {joined && (
            <Joined
              words={[
                pro.current && `Until ${dateOf(pro.current.endsAt)}.`,
                rates &&
                  `From now, you keep ${100 - rates.proPercent}% of every tip.`,
              ]
                .filter(Boolean)
                .join(' ')}
              studioOn={studioOn}
            />
          )}
          {plan.grace && pro.current && (
            <Notice
              title="Your Pro month has ended"
              body={`Pay by ${dateOf(pro.current.graceEndsAt)} to keep Pro. After that your page goes back to Free. Nothing is deleted.`}
              {...(pay
                ? { action: { label: payWords(true, true), onPress: pay } }
                : {})}
            />
          )}
          <PlanNotices
            // The welcome above already says the payment is in.
            plan={joined ? { ...plan, followed: null } : plan}
            onPay={pay}
          />
          <Columns>
            {onPro ? (
              <Mine plan={plan} onPay={pay} />
            ) : (
              <Offer plan={plan} onPay={pay} />
            )}
            {onPro ? (
              <UseIt studioOn={studioOn} />
            ) : (
              <Stack>
                {even !== null && price && (
                  <PaysForItself
                    evenMinor={even.toString()}
                    priceMinor={price.amountMinor}
                  />
                )}
                <Card title="If you stop">
                  <Quiet>{IF_YOU_STOP}</Quiet>
                </Card>
              </Stack>
            )}
          </Columns>
          <ProList />
        </Stack>
      </Screen>
      <Fresh open={paying}>
        <PaySheet
          plan={plan}
          open={paying}
          onClose={() => {
            setPaying(false);
            plan.clearProblem();
          }}
        />
      </Fresh>
    </>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Txt color={t.cardQuiet}>{children}</Txt>;
}
function Soft({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.sheetQuiet} style={styles.soft}>
      {children}
    </Txt>
  );
}

function Joined({ words, studioOn }: { words: string; studioOn: boolean }) {
  return (
    <View accessibilityLiveRegion="polite" style={styles.joined}>
      <Heart mood="glad" size={96} />
      <View style={styles.grow}>
        <Txt kind="title" color={BRAND.black} accessibilityRole="header">
          You’re on Pro
        </Txt>
        <Txt color={BRAND.black}>{words}</Txt>
        {studioOn && (
          <Button
            small
            light
            style={styles.design}
            label="Design my page"
            href="/dashboard/studio"
          />
        )}
      </View>
    </View>
  );
}

/** On Free: the price, what is kept of the same tip on each plan, and buying it. */
function Offer({ plan, onPay }: { plan: Plan; onPay?: () => void }) {
  const t = useTheme();
  const online = useOnline();
  const under = useBigWords();
  const { price, pro, planFeeRead } = plan;
  const rates = planFeeRead.state === 'read' ? planFeeRead.fees : null;
  const saved = pro?.savings?.amountMinor;
  return (
    <Panel title="Keep more of every tip">
      {price ? (
        <View style={styles.price} accessible>
          <Txt kind="big" color={t.sheetInk}>
            <Price minor={price.amountMinor} />
          </Txt>
          <Txt weight={600} color={t.sheetInk}>
            a month
          </Txt>
          {price.oldAmountMinor && (
            <Txt
              weight={600}
              color={t.sheetQuiet}
              accessibilityLabel={`It was ${formatNaira(price.oldAmountMinor)}`}
              style={styles.old}
            >
              <Price minor={price.oldAmountMinor} />
            </Txt>
          )}
        </View>
      ) : (
        <Txt kind="big" color={t.sheetInk} style={styles.soon}>
          Price coming soon
        </Txt>
      )}
      {rates && (
        <>
          <View style={[styles.keep, under ? styles.under : null]}>
            <Kept plan="Free" percent={rates.freePercent} />
            <Kept plan="Pro" percent={rates.proPercent} />
          </View>
          <Soft>
            {`TipMe keeps ${rates.proPercent}% of each tip, not ${rates.freePercent}%.`}
            {saved && BigInt(saved) > 0n && (
              <>
                {' On Pro you’d have kept '}
                <Money minor={saved} />
                {' more in the last 12 weeks.'}
              </>
            )}
          </Soft>
        </>
      )}
      {onPay ? (
        <View style={styles.acts}>
          <Button
            full
            kind="purple"
            label={online ? 'Get Pro' : 'Get Pro when you’re back online'}
            disabled={!online}
            onPress={onPay}
          />
          <Soft>
            One month at a time. It doesn’t renew unless you turn that on.
          </Soft>
        </View>
      ) : PRO_BUYING === 'off' ? (
        <Soft>You can get Pro on the website.</Soft>
      ) : (
        !plan.canBuy && (
          <View style={styles.acts}>
            <Button full kind="purple" label="Ask for Pro" href={ASK_FOR_PRO} />
            <Soft>
              Pro isn’t open to buy yet. The TipMe team can turn it on for your
              page.
            </Soft>
          </View>
        )
      )}
    </Panel>
  );
}

function Kept({ plan, percent }: { plan: 'Free' | 'Pro'; percent: number }) {
  const t = useTheme();
  const on = plan === 'Pro';
  const ink = on ? BRAND.black : t.sheetInk;
  return (
    <View
      accessible
      style={[styles.kept, { backgroundColor: on ? BRAND.lilac : t.sheetTile }]}
    >
      <Txt kind="tiny" weight={600} color={ink}>
        On a <Price minor={String(SAMPLE_TIP_MINOR)} /> tip, {plan}
      </Txt>
      <Txt
        kind="figure"
        color={ink}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
      >
        <Price minor={keptOf(SAMPLE_TIP_MINOR, percent).toString()} />
      </Txt>
    </View>
  );
}

const PaysForItself = ({
  evenMinor,
  priceMinor,
}: {
  evenMinor: string;
  priceMinor: string;
}) => {
  const t = useTheme();
  return (
    <Card title="When Pro pays for itself">
      <Txt kind="lead" color={t.cardInk}>
        <Price minor={evenMinor} /> in tips a month
      </Txt>
      <Quiet>
        Above that, the lower fee saves you more than{' '}
        <Price minor={priceMinor} />. Below it, you’re paying for what’s in the
        list.
      </Quiet>
    </Card>
  );
};

/** On Pro: until when, what it kept, and the next month. */
function Mine({ plan, onPay }: { plan: Plan; onPay?: () => void }) {
  const online = useOnline();
  const { pro, price, grace } = plan;
  if (!pro) return null;
  const words = onProWords(pro, {
    grace,
    price: price && formatNaira(price.amountMinor),
  });
  const saved = pro.savings?.amountMinor;
  return (
    <Panel title={words.title}>
      {words.body !== '' && (
        <Soft>
          <Words of={words.body} />
        </Soft>
      )}
      {saved && BigInt(saved) > 0n && (
        <View
          accessible
          style={[styles.kept, styles.one, { backgroundColor: BRAND.lilac }]}
        >
          <Txt kind="tiny" weight={600} color={BRAND.black}>
            Pro kept you, in the last 12 weeks
          </Txt>
          <Txt kind="figure" color={BRAND.black}>
            <Money minor={saved} />
          </Txt>
        </View>
      )}
      <View style={styles.acts}>
        {onPay && (
          <Button
            full
            kind="purple"
            label={
              online ? payWords(true, grace) : 'Pay when you’re back online'
            }
            disabled={!online}
            onPress={onPay}
          />
        )}
        <Button full kind="quiet" label="See my plan" href={PLAN_HREF} />
      </View>
    </Panel>
  );
}

/** Where what they pay for is used. */
function UseIt({ studioOn }: { studioOn: boolean }) {
  const more = STUDIO_STYLE_IDS.length - STUDIO_FREE_STYLES.length;
  return (
    <Card title="Use what you’re paying for">
      {studioOn && (
        <Row
          first
          title="Design my page"
          small={`${more} more styles and every cover`}
          href="/dashboard/studio"
        />
      )}
      <Row
        first={!studioOn}
        title="My QR"
        small="30 more designs"
        href="/dashboard/qr"
      />
      <MonthRow />
      <Row
        title="Tip amounts"
        small="Set your own"
        href="/dashboard/settings#tip-amounts"
      />
    </Card>
  );
}

function ProList() {
  const t = useTheme();
  return (
    <>
      <Txt
        kind="panel"
        color={t.ink}
        accessibilityRole="header"
        style={styles.list}
      >
        What’s in Pro
      </Txt>
      <Columns>
        {PRO_LIST.map((group) => (
          <Card key={group.title} title={group.title}>
            {group.items.map((item, i) => (
              <Item key={item.name} item={item} first={i === 0} />
            ))}
          </Card>
        ))}
      </Columns>
    </>
  );
}
function Item({ item, first }: { item: ProItem; first: boolean }) {
  return (
    <Row
      first={first}
      title={item.name}
      small={item.detail}
      lines={4}
      {...(item.coming
        ? {
            end: <PlainTag>Coming</PlainTag>,
          }
        : {})}
    />
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  soft: { marginTop: 6 },
  joined: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 18,
    paddingHorizontal: 20,
    borderRadius: RADIUS.card,
    backgroundColor: BRAND.moment,
  },
  design: { marginTop: 12 },
  price: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 8,
    marginTop: 8,
  },
  old: { fontSize: 20, lineHeight: 26, textDecorationLine: 'line-through' },
  soon: { marginTop: 8 },
  keep: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 6 },
  under: { flexDirection: 'column' },
  kept: {
    flexGrow: 1,
    flexBasis: 0,
    gap: 2,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
  },
  one: { flexBasis: 'auto', marginTop: 14 },
  acts: { gap: 8, marginTop: 16 },
  list: { marginTop: 14, marginHorizontal: 4 },
});
