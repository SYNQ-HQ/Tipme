import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Ask } from '~/ui/ask';
import { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { useStudioOn } from '@/components/dashboard-poster/lower/use-studio-on';
import { useLiveEvents } from '@/components/live/live-provider';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import {
  chargedOn,
  keptOf,
  paysForItselfMinor,
  worthOf,
  type Worth,
} from '@/lib/redesign-pro';
import { sideBySide } from '@/lib/redesign-settings';
import { Moves } from '~/settings/moves';
import { Words } from '~/settings/parts';
import { PlanNotices, type Plan } from '~/settings/plan-notices';
import { Heart } from '~/ui/heart';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Money } from '~/ui/money';
import { Bones, LoadFailed, Notice, Problem, RowBones } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useBigWords, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import {
  getPro,
  isOwed,
  MANAGE,
  restore,
  sells,
  startedByCard,
  STORE,
  useBuying,
  useStorePrice,
} from './buying';
import { PHONE_STORE, shop, type StorePrice } from './shop';
import { worthAtStore } from './store-worth';
import { planWords } from './words';

const SIGNALS = ['pro.changed', 'profile.changed'] as const;
/** The tip the two rates are shown on. */
// Not ₦5,000: that is what Pro costs, and the page must never look like it holds a typed-in price.
const SAMPLE_TIP_MINOR = 1_000_000;
const TITLE = 'TipMe Pro';

/**
 * The plan (the board, batch 22): on Free, what Pro costs and gives, and getting it from the phone's store;
 * on Pro, until when, and where it is used. Settings' address and Pro's own open this one page.
 */
export function Pro() {
  const plan = useProPlan();
  const { pro, onPro, load } = plan;
  const { said } = useBuying();
  const sale = sells(plan);
  const { price, read: readPrice } = useStorePrice(sale !== null);
  useLiveEvents(SIGNALS, load, { resync: false });
  // Bought, here or on another screen (buying.ts says so).
  useEffect(() => {
    const back = () => void load();
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [load]);

  if (!pro)
    return (
      <Screen title={TITLE} small reads={[{ reload: load }]}>
        {plan.loadFailed ? (
          <LoadFailed
            title="We couldn’t load your plan"
            body="Nothing about it has changed."
            onRetry={load}
          />
        ) : (
          <Section>
            <RowBones rows={3} label="Loading your plan" />
          </Section>
        )}
      </Screen>
    );
  const offered = !onPro || sale !== null;
  const buyable = offered && sale !== null && !isOwed(said) && price !== null;
  return (
    <Screen
      title={TITLE}
      small
      reads={[{ reload: load }, sale ? { reload: readPrice } : null]}
      foot={
        buyable && <Get account={sale.account} ready={price !== undefined} />
      }
    >
      <Moves />
      {plan.grace && pro.current && (
        <Notice
          title="Your Pro month has ended"
          body={planWords(pro, { grace: true, price: null }).body}
        />
      )}
      <PlanNotices plan={plan} />
      {offered ? (
        <Offer
          plan={plan}
          sold={sale !== null}
          price={price}
          onReadPrice={readPrice}
        />
      ) : (
        <Mine
          plan={plan}
          // Joined just now, by our server's own word: the one place the heart is glad here.
          joined={said === 'done' && plan.inStore !== null}
        />
      )}
    </Screen>
  );
}

/** A star, and what the page is about. */
function Top({
  title,
  words,
  glad = false,
}: {
  title: string;
  words?: string;
  glad?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={styles.top} accessibilityLiveRegion="polite">
      {glad ? (
        <Heart mood="glad" size={96} />
      ) : (
        <Icon name="star" color={t.link} size={44} />
      )}
      <Txt kind="lead" color={t.ink} center accessibilityRole="header">
        {title}
      </Txt>
      {words ? (
        <Txt color={t.cardQuiet} center>
          <Words of={words} />
        </Txt>
      ) : null}
    </View>
  );
}

/** Stays at the foot of the page: the store's own sheet, and what Apple asks an app to say beside it. */
function Get({ account, ready }: { account: string; ready: boolean }) {
  const t = useTheme();
  const online = useOnline();
  const { busy, said } = useBuying();
  return (
    <View style={styles.get}>
      <Problem>
        {said !== null && typeof said === 'object' ? said.problem : null}
      </Problem>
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
        disabled={!online || !ready || busy !== null}
        onPress={() => void getPro(account)}
      />
      <Txt kind="tiny" color={t.cardQuiet} center>
        {`Renews monthly. Cancel in ${STORE}.`}
      </Txt>
    </View>
  );
}

/** On Free, or when a month has ended. */
function Offer({
  plan,
  sold,
  price,
  onReadPrice,
}: {
  plan: Plan;
  /** The phone's store may sell it to this page now. */
  sold: boolean;
  /** Undefined while the store is asked. */
  price: StorePrice | null | undefined;
  onReadPrice: () => Promise<void>;
}) {
  const t = useTheme();
  const online = useOnline();
  const { busy } = useBuying();
  const { pro, planFeeRead } = plan;
  const rates = planFeeRead.state === 'read' ? planFeeRead.fees : null;
  const saved = pro?.savings?.amountMinor;
  const [reading, setReading] = useState(false);
  const readPrice = async () => {
    setReading(true);
    await onReadPrice();
    setReading(false);
  };
  const even =
    price?.nairaMinor && rates
      ? paysForItselfMinor(price.nairaMinor, rates)
      : null;
  const rows = sideBySide({
    // It is over the list, at the store's own price.
    price: null,
    rates,
    kept: rates && {
      label: `You keep from ${formatNaira(SAMPLE_TIP_MINOR)}`,
      free: formatNaira(keptOf(SAMPLE_TIP_MINOR, rates.freePercent)),
      pro: formatNaira(keptOf(SAMPLE_TIP_MINOR, rates.proPercent)),
    },
  });
  // Only while suggestions are on (pro_suggestions): what Pro does first, then their own numbers.
  const worth = (pro?.plan === 'free' && pro.worth) || null;
  const said =
    worth && price?.nairaMinor
      ? worthOf(
          worthAtStore(
            worth,
            plan.price?.amountMinor ?? null,
            price.nairaMinor,
          ),
          price.nairaMinor,
          rates,
        )
      : null;
  const foot = worth
    ? []
    : [
        even !== null &&
          `Pro pays for itself above ${formatNaira(even)} in tips a month.`,
        saved &&
          BigInt(saved) > 0n &&
          `On Pro you’d have kept ${formatNaira(saved)} more in the last 12 weeks.`,
      ].filter(Boolean);
  return (
    <>
      <Top
        title={worth ? 'Do more with your page' : 'Keep more of every tip'}
        words={sold && price ? `${price.shown} a month` : undefined}
      />
      {sold && price === undefined && (
        <Bones label="Loading the price" heights={[22]} />
      )}
      {sold && price === null && (
        <Section
          foot={`We couldn’t get the price from ${STORE}. Check your connection, then try again.`}
          bad
        >
          <ListRow
            title="Try again"
            ink="link"
            busy={reading}
            disabled={!online}
            end={reading && <ActivityIndicator />}
            onPress={() => void readPrice()}
          />
        </Section>
      )}
      {!sold && !plan.retrying && !startedByCard(plan) && (
        <Notice quiet icon="info" body="Pro isn’t available in the app yet." />
      )}
      {said && price && <WorthIt said={said} price={price.shown} />}
      <Section foot={foot.length > 0 ? foot.join(' ') : undefined}>
        {[
          <Names key="names" />,
          ...rows.map((row) => <Sides key={row.what} {...row} />),
        ]}
      </Section>
      <Section>
        {[
          <ListRow
            key="all"
            title="Everything in Pro"
            href="/dashboard/pro/all"
          />,
          sold && (
            <ListRow
              key="restore"
              title="Restore purchase"
              ink="link"
              busy={busy === 'restoring'}
              end={busy === 'restoring' && <ActivityIndicator />}
              onPress={() => void restore()}
            />
          ),
        ]}
      </Section>
      {sold && (
        <View style={styles.links}>
          <TextButton label="Terms" color={t.link} href="/legal/terms" />
          <TextButton label="Privacy" color={t.link} href="/legal/privacy" />
        </View>
      )}
    </>
  );
}

/** Whether it is worth it for them, from what they were tipped (the board, batch 42). Never a promise. */
function WorthIt({ said, price }: { said: Worth; price: string }) {
  return (
    <Section testID="pro-worth">
      {said.kind === 'saved' ? (
        <ListRow
          title={
            <>
              Pro would have saved you <Money minor={said.savedMinor} /> last
              month
            </>
          }
          small={
            <>
              You got <Money minor={said.tipsMinor} /> in tips. That’s after
              paying {price} for Pro.
            </>
          }
          lines={4}
        />
      ) : (
        <ListRow
          title="Free is enough for now"
          small={
            <>
              You got <Money minor={said.tipsMinor} /> in tips in the last 30
              days. The lower fee only pays for Pro above{' '}
              {formatNaira(said.evenMinor)}.
            </>
          }
          lines={5}
        />
      )}
    </Section>
  );
}

function Names() {
  const t = useTheme();
  // Very large words have the two names beside their answers instead.
  if (useBigWords())
    return (
      <View style={styles.side}>
        <Txt weight={600} color={t.cardInk}>
          Free and Pro
        </Txt>
      </View>
    );
  return (
    <View style={styles.side} accessibilityElementsHidden>
      <View style={styles.what} />
      <Txt weight={600} color={t.cardInk} style={styles.cell}>
        Free
      </Txt>
      <Txt weight={600} color={t.link} style={styles.cell}>
        Pro
      </Txt>
    </View>
  );
}
/** One line of Free and Pro. Prices of a plan never hide: they are nobody's money. */
function Sides({
  what,
  free,
  pro,
}: {
  what: string;
  free: string;
  pro: string;
}) {
  const t = useTheme();
  const under = useBigWords();
  return (
    <View
      accessible
      accessibilityLabel={`${what}. Free: ${free}. Pro: ${pro}`}
      style={[styles.side, under ? styles.under : null]}
    >
      <Txt color={t.cardInk} style={under ? null : styles.what}>
        <Words of={what} />
      </Txt>
      <Txt color={t.cardInk} style={under ? null : styles.cell}>
        {under && 'Free: '}
        <Words of={free} />
      </Txt>
      <Txt weight={600} color={t.cardInk} style={under ? null : styles.cell}>
        {under && 'Pro: '}
        <Words of={pro} />
      </Txt>
    </View>
  );
}

/** On Pro: until when, what it kept, and where it is used. */
function Mine({ plan, joined }: { plan: Plan; joined: boolean }) {
  const { pro, price, grace, planFeeRead } = plan;
  const studioOn = useStudioOn(pro?.plan);
  if (!pro) return null;
  const words = planWords(pro, {
    grace,
    // What the saved card pays, on the website's own plan.
    price: price && formatNaira(price.amountMinor),
  });
  const saved = pro.savings?.amountMinor;
  const month = pro.current;
  const renews = plan.renewOn || (plan.inStore?.renews ?? false);
  const until = plan.inStore?.paidUntil ?? month?.endsAt;
  return (
    <>
      <Top
        title={words.title}
        words={
          joined && planFeeRead.state === 'read'
            ? `From now, you keep ${100 - planFeeRead.fees.proPercent}% of every tip.`
            : words.body
        }
        glad={joined}
      />
      <Section>
        {[
          saved && BigInt(saved) > 0n && (
            <ListRow
              key="saved"
              title="Pro has kept you"
              small="In the last 12 weeks"
              value={<Money minor={saved} />}
              strong
            />
          ),
          studioOn && (
            <ListRow
              key="design"
              title="Design your page"
              href="/dashboard/studio"
            />
          ),
          <ListRow key="qr" title="QR designs" href="/dashboard/qr" />,
          <ListRow
            key="amounts"
            title="Your own amounts"
            href="/dashboard/settings/tip-amounts"
          />,
        ]}
      </Section>
      <Section
        foot={
          renews && until
            ? `If you stop, you keep Pro until ${dateOf(until)}. Nothing is deleted.`
            : undefined
        }
      >
        {[
          <ListRow
            key="all"
            title="Everything in Pro"
            href="/dashboard/pro/all"
          />,
          plan.inStore?.name === PHONE_STORE && (
            <ListRow
              key="manage"
              title={MANAGE}
              ink="link"
              onPress={() => void shop.manage()}
            />
          ),
          plan.renewOn && month && (
            <ListRow
              key="stop"
              title="Turn off auto-renew"
              ink="bad"
              busy={plan.busy}
              end={plan.busy && <ActivityIndicator />}
              onPress={() =>
                Ask.alert(
                  'Turn off auto-renew?',
                  `Your card won’t be charged on ${chargedOn(month.endsAt)}. You keep Pro until ${dateOf(month.endsAt)}, and we’ll remind you before then.`,
                  [
                    { text: 'Keep it on', style: 'cancel' },
                    {
                      text: 'Turn it off',
                      style: 'destructive',
                      // The notice above the plan says whether it worked.
                      onPress: () => void plan.stopRenewing(),
                    },
                  ],
                )
              }
            />
          ),
        ]}
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  top: {
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    marginBottom: 24,
    marginHorizontal: 16,
  },
  get: { gap: 8 },
  side: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  under: { flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  // Wide enough for "Running campaigns" on one line of a 360 wide phone.
  what: { flex: 2.3 },
  cell: { flex: 1, textAlign: 'right' },
  links: { flexDirection: 'row', justifyContent: 'center', gap: 24 },
});
