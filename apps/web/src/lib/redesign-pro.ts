// The redesigned Pro page's words and sums (approved on the review board, 24 Dec 2026), shared with
// Settings → Plan. Pure, so unit tested. No price or fee is written here: the price is the server's and
// the rates are the live plan fees; limits come from the code that enforces them. Relative imports (and
// workspace packages) only: node --test reads this file.
import {
  FREE_CAMPAIGN_LIMIT,
  FREE_QR_STYLES,
  PRO_CAMPAIGN_LIMIT,
  PRO_LINK_LIMIT,
  PRO_QR_STYLES,
  STUDIO_FREE_STYLES,
  STUDIO_STYLE_IDS,
  type MyPro,
  type ProWorth,
  type StoreName,
} from '@tipme/contracts';
import { nextPeriodStart, PRO_GRACE_DAYS, proPeriodEnd } from '@tipme/domain';
import { dateOf } from './lagos-time.ts';
import { paidInStore, storeWords } from './pro-store.ts';

export interface PlanRates {
  freePercent: number;
  proPercent: number;
}

/** Hundredths of a percent, so 2.5% is a whole number. */
const bps = (percent: number) => BigInt(Math.round(percent * 100));

/** What is left of an amount once TipMe has kept its share. */
export const keptOf = (amountMinor: number, ratePercent: number): bigint =>
  (BigInt(amountMinor) * (BigInt(10_000) - bps(ratePercent))) / BigInt(10_000);

/**
 * The tips a month from which the lower fee saves more than Pro costs, to the next whole naira. Null
 * when Pro's fee is not lower: then it never does.
 */
export function paysForItselfMinor(
  priceMinor: string,
  rates: PlanRates,
): bigint | null {
  const saved = bps(rates.freePercent) - bps(rates.proPercent);
  if (saved <= BigInt(0)) return null;
  const naira = saved * BigInt(100);
  return (
    ((BigInt(priceMinor) * BigInt(10_000) + naira - BigInt(1)) / naira) *
    BigInt(100)
  );
}

/** What the page says to "Is it worth it for you?" (board batch 42); null when it has nothing true to say. */
export type Worth =
  | {
      kind: 'saved';
      savedMinor: string;
      tipsMinor: string;
      priceMinor: string;
    }
  | { kind: 'enough'; tipsMinor: string; evenMinor: string };

export function worthOf(
  worth: ProWorth,
  priceMinor: string,
  rates: PlanRates | null,
): Worth | null {
  if (worth.lastMonth) return { kind: 'saved', ...worth.lastMonth, priceMinor };
  const even = rates && paysForItselfMinor(priceMinor, rates);
  // Past that amount already, "Free is enough" would be untrue.
  if (!even || BigInt(worth.tips30Minor) >= even) return null;
  return {
    kind: 'enough',
    tipsMinor: worth.tips30Minor,
    evenMinor: even.toString(),
  };
}

/** What Pro does, in three lines above the price's button (board batch 42). */
export const PRO_TICKS: readonly string[] = [
  `A code for each place, up to ${PRO_CAMPAIGN_LIMIT}`,
  `${STUDIO_STYLE_IDS.length} page styles and ${FREE_QR_STYLES.length + PRO_QR_STYLES.length} QR designs`,
  `Your own tip amounts, and ${PRO_LINK_LIMIT} links`,
];

/** The month a payment now would buy, as the server works it out (packages/domain/src/pro.ts). */
export function monthBought(
  current: MyPro['current'],
  now: Date,
): { from: string; until: string } {
  const start = nextPeriodStart(
    now,
    current && {
      endsAt: new Date(current.endsAt),
      graceEndsAt: new Date(current.graceEndsAt),
    },
  );
  return {
    from: start === now ? 'today' : dateOf(start.toISOString()),
    until: dateOf(proPeriodEnd(start).toISOString()),
  };
}

/** The day a saved card is charged: the one before the month ends. */
export const chargedOn = (endsAt: string) =>
  dateOf(new Date(Date.parse(endsAt) - 86_400_000).toISOString());

/** The words for the one purchase. */
export const payWords = (onPro: boolean, grace: boolean) =>
  !onPro ? 'Get Pro' : grace ? 'Pay to keep Pro' : 'Pay for next month';

type PlanFacts = Pick<MyPro, 'source' | 'current' | 'next' | 'autoRenew'> &
  Partial<Pick<MyPro, 'store'>>;

/** Someone on Pro: until when, and what happens then. */
export function onProWords(
  pro: PlanFacts,
  options: { grace: boolean; price: string | null; phone?: StoreName },
): { title: string; body: string } {
  const { current, next, store } = pro;
  // The phone's store sold it, and goes on charging whatever else is paid or granted.
  if (store && paidInStore(current))
    return {
      title: 'You’re on Pro',
      body: storeWords(store, options.phone),
    };
  if (next)
    return {
      title: `You’re on Pro until ${dateOf(next.endsAt)}`,
      body: 'Next month is already paid.',
    };
  // Staff turned it on: nothing to pay while that lasts, whatever month was paid before it.
  if (pro.source === 'staff' || !current)
    return {
      title: 'You’re on Pro',
      body:
        pro.source === 'staff'
          ? 'The TipMe team turned it on. There’s nothing to pay.'
          : '',
    };
  if (options.grace)
    return {
      title: `Pro ended ${dateOf(current.endsAt)}`,
      body: `You still have Pro until ${dateOf(current.graceEndsAt)}. Pay by then to keep it.`,
    };
  return {
    title: `You’re on Pro until ${dateOf(current.endsAt)}`,
    body: pro.autoRenew.on
      ? `Your card pays ${options.price ?? 'the price'} on ${chargedOn(current.endsAt)}, a day before your month ends.`
      : `It doesn’t renew by itself. Pay for next month, or do nothing. You then have ${PRO_GRACE_DAYS} more days to pay before you move to Free.`,
  };
}

export const IF_YOU_STOP = `You keep Pro to the end of the month you paid for, and ${PRO_GRACE_DAYS} days more. Then your page goes back to Free by itself. Nothing is deleted.`;

export const IF_YOU_STOP_SHORT =
  'Your page goes back to Free by itself. Nothing is deleted.';

export interface ProItem {
  name: string;
  detail: string;
  /** Not shipped to everyone on Pro yet (lib/pro-features.ts says the same). */
  coming?: true;
}

/** What Pro has, in three cards. */
export const PRO_LIST: readonly {
  title: string;
  items: readonly ProItem[];
}[] = [
  {
    title: 'Make it yours',
    items: [
      {
        name: `${STUDIO_STYLE_IDS.length} page styles`,
        detail: `Free has ${STUDIO_FREE_STYLES.length}.`,
      },
      {
        name: 'Every moving cover, in any colour',
        detail: 'Choose a slow loop, or play once.',
      },
      {
        name: '30 more QR designs',
        detail:
          'And nine print shapes, like a counter card, poster or sticker.',
      },
      {
        name: 'Your own tip amounts',
        detail: 'Up to four, your smallest tip, and where your page starts.',
      },
      {
        name: `${PRO_LINK_LIMIT} links, one big`,
        detail:
          'In your order, with your website, Telegram, LinkedIn and more.',
      },
      {
        name: 'Three username changes',
        detail: 'Your old one keeps leading to your page.',
      },
      {
        name: 'Thank-you card styles',
        detail:
          'And your signature. No TipMe invitation at the foot of your page.',
      },
    ],
  },
  {
    title: 'See what works',
    items: [
      {
        name: 'Earnings against last time',
        detail: 'This week, month or year beside the same days before.',
      },
      { name: 'Your month', detail: 'A look back each month, ready to share.' },
      {
        name: `${PRO_CAMPAIGN_LIMIT} running campaigns`,
        detail: `A link and QR code for each place. Free has ${FREE_CAMPAIGN_LIMIT}.`,
      },
      {
        name: 'Who comes back',
        detail:
          'How many tipped you more than once, if they chose to be recognised.',
      },
    ],
  },
  {
    title: 'Get help first',
    items: [
      { name: 'Answered first', detail: 'Your messages go to the front.' },
    ],
  },
];
