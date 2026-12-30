import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { STUDIO_FREE_STYLES, STUDIO_STYLE_IDS } from '@tipme/contracts';
import { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { useStudioOn } from '@/components/dashboard-poster/lower/use-studio-on';
import { useLiveEvents } from '@/components/live/live-provider';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import { PLAN_HREF } from '@/lib/pro-buy';
import {
  keptOf,
  paysForItselfMinor,
  PRO_LIST,
  type ProItem,
} from '@/lib/redesign-pro';
import { PlainTag } from '~/help/plain-tag';
import { MonthRow } from '~/home/look-back-rows';
import { Price, Words } from '~/settings/parts';
import { ManageStore, PlanNotices, type Plan } from '~/settings/plan-notices';
import { Heart } from '~/ui/heart';
import { Money } from '~/ui/money';
import {
  Bones,
  Card,
  Columns,
  LoadFailed,
  Notice,
  Panel,
  Problem,
  Row,
  Stack,
} from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, RADIUS, useBigWords, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import {
  getPro,
  isOwed,
  restore,
  sells,
  startedByCard,
  STORE,
  useBuying,
  useStorePrice,
} from './buying';
import type { StorePrice } from './shop';
import { IF_YOU_STOP, planWords } from './words';

const PRO_SIGNALS = ['pro.changed', 'profile.changed'] as const;
/** The tip the two rates are shown on. */
// Not ₦5,000: that is what Pro costs, and the page must never look like it holds a typed-in price.
const SAMPLE_TIP_MINOR = 1_000_000;

/**
 * TipMe Pro: what it costs and gives, when it pays for itself, and getting it from the phone's store,
 * which happens here and nowhere else in the app. The plan is useProPlan()'s; the notices are Settings'.
 */
export function Pro() {
  const plan = useProPlan();
  const studioOn = useStudioOn(plan.pro?.plan);
  const { pro, onPro, load } = plan;
  const { said } = useBuying();
  const sale = sells(plan);
  const { price, read: readPrice } = useStorePrice(sale !== null);
  const reads = [{ reload: load }, sale ? { reload: readPrice } : null];
  useLiveEvents(PRO_SIGNALS, load, { resync: false });
  // Bought, here or on another screen (buying.ts says so).
  useEffect(() => {
    const back = () => void load();
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [load]);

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
  // Joined just now, by our server's own word: the one place the heart is glad here.
  const joined = said === 'done' && plan.inStore !== null;
  const offered = !onPro || sale !== null;
  const even =
    price?.nairaMinor && rates
      ? paysForItselfMinor(price.nairaMinor, rates)
      : null;
  return (
    <Screen title="TipMe Pro" reads={reads}>
      <Stack>
        {joined && (
          <Joined
            words={[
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
            body={planWords(pro, { grace: true, price: null }).body}
          />
        )}
        <PlanNotices plan={plan} />
        <Columns>
          {offered ? (
            <Offer
              plan={plan}
              account={sale?.account ?? null}
              price={price}
              onReadPrice={readPrice}
            />
          ) : (
            <Mine plan={plan} joined={joined} />
          )}
          {!offered ? (
            <UseIt studioOn={studioOn} />
          ) : (
            <Stack>
              {even !== null && price && (
                <PaysForItself
                  evenMinor={even.toString()}
                  price={price.shown}
                />
              )}
              {sale && (
                <Card title="If you stop">
                  <Quiet>{IF_YOU_STOP}</Quiet>
                </Card>
              )}
            </Stack>
          )}
        </Columns>
        <ProList />
      </Stack>
    </Screen>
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

/** On Free, or when a month has ended: the store's price, what is kept of a tip on each plan, and Get Pro. */
function Offer({
  plan,
  account,
  price,
  onReadPrice,
}: {
  plan: Plan;
  /** The page it is bought for; null where it isn't on sale. */
  account: string | null;
  /** Undefined while the store is asked. */
  price: StorePrice | null | undefined;
  onReadPrice: () => Promise<void>;
}) {
  const t = useTheme();
  const online = useOnline();
  const under = useBigWords();
  const { busy, said } = useBuying();
  const { pro, planFeeRead } = plan;
  const rates = planFeeRead.state === 'read' ? planFeeRead.fees : null;
  const saved = pro?.savings?.amountMinor;
  const [reading, setReading] = useState(false);
  const readPrice = async () => {
    setReading(true);
    await onReadPrice();
    setReading(false);
  };
  return (
    <Panel title="Keep more of every tip">
      {account && price && (
        <View style={styles.price} accessible>
          <Txt kind="big" color={t.sheetInk}>
            <Words of={price.shown} />
          </Txt>
          <Txt weight={600} color={t.sheetInk}>
            a month
          </Txt>
        </View>
      )}
      {account && price === undefined && (
        <Bones on="sheet" label="Loading the price" heights={[44]} />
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
      {account && !isOwed(said) ? (
        <View style={styles.acts}>
          {price === null ? (
            <>
              <Soft>{`We couldn’t get the price from ${STORE}. Check your connection, then try again.`}</Soft>
              <Button
                full
                kind="quiet"
                label="Try again"
                busy={reading}
                disabled={!online}
                onPress={() => void readPrice()}
              />
            </>
          ) : (
            <Button
              full
              kind="purple"
              label={
                !online
                  ? 'Get Pro when you’re back online'
                  : busy === 'checking'
                    ? 'Confirming…'
                    : 'Get Pro'
              }
              busy={busy === 'buying' || busy === 'checking'}
              disabled={!online || !price || busy !== null}
              onPress={() => void getPro(account)}
            />
          )}
          <Problem>
            {said !== null && typeof said === 'object' ? said.problem : null}
          </Problem>
          <Soft>{`It renews each month until you cancel it in ${STORE}.`}</Soft>
          <View style={styles.small}>
            <TextButton
              label={
                busy === 'restoring' ? 'Looking for it…' : 'Restore a purchase'
              }
              color={t.sheetLink}
              onPress={() => void restore()}
            />
            <TextButton label="Terms" color={t.sheetLink} href="/legal/terms" />
            <TextButton
              label="Privacy"
              color={t.sheetLink}
              href="/legal/privacy"
            />
          </View>
        </View>
      ) : (
        !account &&
        !plan.retrying &&
        !startedByCard(plan) && <Soft>Pro isn’t available in the app yet.</Soft>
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
  price,
}: {
  evenMinor: string;
  price: string;
}) => {
  const t = useTheme();
  return (
    <Card title="When Pro pays for itself">
      <Txt kind="lead" color={t.cardInk}>
        <Price minor={evenMinor} /> in tips a month
      </Txt>
      <Quiet>
        Above that, the lower fee saves you more than <Words of={price} />.
        Below it, you’re paying for what’s in the list.
      </Quiet>
    </Card>
  );
};

/** On Pro: until when, and what it kept. `joined`: the news above it already says they're on Pro. */
function Mine({ plan, joined }: { plan: Plan; joined: boolean }) {
  const { pro, price, grace } = plan;
  if (!pro) return null;
  const words = planWords(pro, {
    grace,
    price: price && formatNaira(price.amountMinor),
  });
  const saved = pro.savings?.amountMinor;
  return (
    <Panel title={joined ? 'Your plan' : words.title}>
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
        <ManageStore plan={plan} />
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
  small: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18 },
  list: { marginTop: 14, marginHorizontal: 4 },
});
