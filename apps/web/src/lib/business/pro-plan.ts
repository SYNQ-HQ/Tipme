import type {
  BusinessPro,
  BusinessStatus,
  BusinessUsage,
  ManagerRole,
} from '@tipme/contracts';
import { businessLimits } from '@tipme/domain';
import { formatNaira } from '../demo-amount.ts';
import { longDateOf } from '../lagos-time.ts';

// What Business → Plan says in each state (board BP1), and the moments when Free is full (BP2),
// owner 22 Dec 2026. Pure, with relative imports only: node --test reads this file. Every price,
// date and count comes from `GET /v1/me/businesses/:id/pro`. That read has the limits of the plan the
// business is on, not of the other one, so "25 staff, Free has 3" reads businessLimits(): the same
// table the API enforces.

const DAY_MS = 86_400_000;

/** A sentence in parts, so one can be set in bold (the board's em). */
export type Say = { text: string; em?: true }[];

/** What the payment this browser is following came to; null when it follows none. */
export type FollowedPayment =
  'confirming' | 'gave-up' | 'failed' | 'expired' | 'review';

export interface PlanAct {
  kind: 'buy' | 'ask' | 'stop-renewing' | 'staff';
  label: string;
  tone: 'white' | 'outline';
  /** Needs a connection, and there is none. */
  disabled: boolean;
}

export interface PlanSlip {
  id: string;
  tone: 'waiting' | 'error' | 'unsure';
  title: string;
  body: string;
  act?: { kind: 'continue' | 'check-again'; label: string };
}

export interface PlanView {
  state:
    | 'free'
    | 'pending'
    | 'failed'
    | 'on'
    | 'auto'
    | 'grace'
    | 'ended'
    | 'closed'
    | 'manager';
  hi: string;
  big:
    | { kind: 'price'; amountMinor: string; oldAmountMinor: string | null }
    | { kind: 'word'; text: string }
    /** No price is set: never a made-up one. */
    | { kind: 'soon' };
  say: Say;
  acts: PlanAct[];
  slips: PlanSlip[];
  /** What Business Pro gives; null for a location manager. */
  stamps: { label: string; title: string; line: string }[] | null;
  usage: { label: string; used: number; limit: number; note: string | null }[];
}

const people = (n: number) => `${n} staff`;
const places = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`;

/** The paid month has ended and the days to pay have not. */
const graceOn = (current: BusinessPro['current'], now: number): boolean =>
  current !== null &&
  Date.parse(current.endsAt) <= now &&
  now < Date.parse(current.graceEndsAt);

/** Nobody (and no place) can be added: both counts are at their limit or over it. */
const full = (usage: BusinessUsage): boolean =>
  usage.staff.used >= usage.staff.limit &&
  usage.locations.used >= usage.locations.limit;

/** The old price, only when one is set and above the price. */
function oldPrice(price: NonNullable<BusinessPro['price']>): string | null {
  const old = price.oldAmountMinor;
  return old !== undefined && BigInt(old) > BigInt(price.amountMinor)
    ? old
    : null;
}

function stampsOf(on: boolean): NonNullable<PlanView['stamps']> {
  const label = on ? 'Unlocked' : 'Unlocks';
  const free = businessLimits('free');
  const pro = businessLimits('pro');
  return [
    { label, title: people(pro.staff), line: `Free has ${free.staff}` },
    {
      label,
      title: places(pro.locations),
      line: `Free has ${free.locations}. Each has its own page and QR code`,
    },
    {
      label,
      title: 'More for developers',
      line: 'Higher limits for the TipMe API',
    },
  ];
}

function usageOf({ plan, staff, locations }: BusinessUsage): PlanView['usage'] {
  const row = (label: string, { used, limit }: typeof staff) => ({
    label,
    used,
    limit,
    note:
      plan === 'free' && used > limit
        ? `All ${used} keep working. You can’t add more on Free.`
        : null,
  });
  return [row('Staff', staff), row('Places', locations)];
}

/** How a payment stands, beside the plan it hasn't changed. */
function paymentSlip(
  followed: FollowedPayment | null,
  pro: BusinessPro,
  onPro: boolean,
  canContinue: boolean,
): PlanSlip | null {
  switch (followed) {
    case 'gave-up':
      return {
        id: 'gave-up',
        tone: 'unsure',
        title: 'We haven’t heard back about your payment yet',
        body: 'Our payment partner hasn’t confirmed it. Your plan changes only once they do.',
        act: { kind: 'check-again', label: 'Check again' },
      };
    case 'failed':
      return {
        id: 'failed',
        tone: 'error',
        title: 'The payment didn’t go through',
        body: 'Your plan hasn’t changed. You can try again.',
      };
    case 'expired':
      return {
        id: 'expired',
        tone: 'error',
        title: 'This payment timed out',
        body: 'Your plan hasn’t changed. You can start again.',
      };
    case 'review':
      return {
        id: 'review',
        tone: 'unsure',
        title: 'We’re checking this payment',
        body: 'Something about it needs a person to look. We’ll email you when it’s sorted.',
      };
    default:
  }
  if (followed !== 'confirming' && !pro.openPurchase) return null;
  return {
    id: 'pending',
    tone: 'waiting',
    title: 'We’re confirming your payment',
    body: onPro
      ? 'This page updates by itself. Your next month starts only once the payment is confirmed.'
      : 'This page updates by itself. Business Pro starts only once the payment is confirmed.',
    ...(canContinue
      ? { act: { kind: 'continue' as const, label: 'Continue to payment' } }
      : {}),
  };
}

/** A location manager: the plan, the limits and whom to ask. Never a price, a purchase or a button to buy. */
function managerView(
  name: string,
  pro: BusinessPro,
  offline: PlanSlip[],
  now: number,
): PlanView {
  const { used, limit } = pro.usage.staff;
  const ask = (about: string): Say =>
    pro.ownerName
      ? [
          { text: 'Ask the owner, ' },
          { text: pro.ownerName, em: true },
          { text: `, about ${about}.` },
        ]
      : [{ text: `Ask the owner about ${about}.` }];
  const base = {
    state: 'manager' as const,
    acts: [
      {
        kind: 'staff' as const,
        label: 'See staff',
        tone: 'white' as const,
        disabled: false,
      },
    ],
    slips: offline,
    stamps: null,
    usage: usageOf(pro.usage),
  };
  if (pro.plan === 'pro') {
    const ends = pro.next?.endsAt ?? pro.current?.endsAt;
    return {
      ...base,
      hi: `${name} is on Pro.`,
      big: { kind: 'word', text: 'On.' },
      say: graceOn(pro.current, now)
        ? [{ text: 'Its month has ended. ' }, ...ask('renewing it')]
        : ends
          ? [
              { text: 'Paid until ' },
              { text: longDateOf(ends), em: true },
              { text: '.' },
            ]
          : [],
    };
  }
  return {
    ...base,
    hi: `${name} is on Free.`,
    big: { kind: 'word', text: 'Free.' },
    say: [
      {
        text:
          used > limit
            ? `It has ${people(used)}, and Free allows ${limit}. `
            : used === limit
              ? `It has all ${people(limit)} that Free allows. `
              : `It has ${used} of the ${people(limit)} that Free allows. `,
      },
      ...ask('Business Pro'),
    ],
  };
}

/** The whole screen, from the API's answer. */
export function planView({
  name,
  role,
  status,
  pro,
  followed,
  online,
  resumeHref,
  now = Date.now(),
}: {
  name: string;
  role: ManagerRole;
  status: BusinessStatus;
  pro: BusinessPro;
  followed: FollowedPayment | null;
  online: boolean;
  /** An unfinished payment's way back to the checkout, when it can still be paid. */
  resumeHref: string | null;
  now?: number;
}): PlanView {
  const offline: PlanSlip[] = online
    ? []
    : [
        {
          id: 'offline',
          tone: 'unsure',
          title: 'You’re offline',
          body:
            role === 'owner'
              ? 'Paying needs a connection. This is what we last had.'
              : 'This is what we last had.',
        },
      ];
  if (role !== 'owner') return managerView(name, pro, offline, now);

  const onPro = pro.plan === 'pro';
  const grace = onPro && graceOn(pro.current, now);
  const ended = !onPro && pro.lapsedAt !== null;
  const closed = !pro.billingOn || pro.price === null;
  const payment = paymentSlip(followed, pro, onPro, resumeHref !== null);
  const waiting = payment?.id === 'pending' || payment?.id === 'gave-up';
  const price: PlanView['big'] = pro.price
    ? {
        kind: 'price',
        amountMinor: pro.price.amountMinor,
        oldAmountMinor: oldPrice(pro.price),
      }
    : { kind: 'soon' };
  const act = (
    kind: PlanAct['kind'],
    label: string,
    tone: PlanAct['tone'] = 'white',
  ): PlanAct => ({
    kind,
    label,
    tone,
    disabled: !online && (kind === 'buy' || kind === 'stop-renewing'),
  });
  const slips = [...offline, ...(payment ? [payment] : [])];
  const common = { stamps: stampsOf(onPro), usage: usageOf(pro.usage) };

  if (onPro && !grace) {
    const paidUntil = pro.next?.endsAt ?? pro.current?.endsAt ?? null;
    const renews = pro.autoRenew.on && pro.price !== null && paidUntil !== null;
    // "The month will be paid by itself a day before it ends" (BusinessPro.autoRenew).
    const renewsAt = renews ? Date.parse(paidUntil) - DAY_MS : 0;
    const say: Say = !paidUntil
      ? []
      : renews && renewsAt > now
        ? [
            { text: 'Renews on ' },
            { text: longDateOf(new Date(renewsAt).toISOString()), em: true },
            {
              text: ` for ${formatNaira(pro.price!.amountMinor)}, from the saved card.`,
            },
          ]
        : [
            { text: 'Paid until ' },
            { text: longDateOf(paidUntil), em: true },
            {
              text: pro.autoRenew.on
                ? '. It renews from the saved card.'
                : '. It doesn’t renew by itself.',
            },
          ];
    const first = pro.autoRenew.on
      ? act('stop-renewing', 'Turn off auto-renew')
      : !closed && pro.canBuy && !pro.next && !waiting
        ? act('buy', 'Pay for next month')
        : null;
    return {
      ...common,
      state: pro.autoRenew.on ? 'auto' : 'on',
      hi: `${name} is on Pro.`,
      big: { kind: 'word', text: 'On.' },
      say,
      acts: first
        ? [first, act('staff', 'See staff', 'outline')]
        : [act('staff', 'See staff')],
      slips,
    };
  }

  // Free, ended, or in the days to pay: a month can be bought here.
  const acts: PlanAct[] = waiting
    ? []
    : closed
      ? [act('ask', 'Ask for Business Pro')]
      : !pro.canBuy
        ? []
        : [
            act(
              'buy',
              grace || ended ? 'Renew Business Pro' : 'Get Business Pro',
            ),
          ];
  if (grace && pro.autoRenew.on)
    acts.push(act('stop-renewing', 'Turn off auto-renew', 'outline'));
  if (!waiting && closed)
    slips.push({
      id: 'closed',
      tone: 'waiting',
      title: 'Buying opens soon',
      body: 'Until then, the TipMe team can help if you need more staff or places.',
    });
  else if (!waiting && !pro.canBuy)
    slips.push(
      status === 'suspended'
        ? {
            id: 'paused',
            tone: 'waiting',
            title: `TipMe has paused ${name}`,
            body: 'You can get Business Pro once it’s open again.',
          }
        : {
            id: 'unverified',
            tone: 'waiting',
            title: 'You can’t get Business Pro yet',
            body: `You can once TipMe has verified ${name}.`,
          },
    );
  if (grace && pro.current && !closed)
    slips.push({
      id: 'grace',
      tone: 'waiting',
      title: `Pay by ${longDateOf(pro.current.graceEndsAt)}`,
      body: `After that ${name} goes back to Free. Nobody is removed and nothing is deleted.`,
    });

  if (grace && pro.current) {
    const days = Math.ceil(
      (Date.parse(pro.current.graceEndsAt) - now) / DAY_MS,
    );
    return {
      ...common,
      state: waiting ? 'pending' : 'grace',
      hi: 'Your month has ended.',
      big: price,
      say: [
        { text: 'Everything still works for ' },
        { text: `${days} more ${days === 1 ? 'day' : 'days'}`, em: true },
        { text: '.' },
      ],
      acts,
      slips,
    };
  }
  const { staff, locations } = pro.usage;
  if (ended)
    return {
      ...common,
      state: waiting ? 'pending' : 'ended',
      hi: 'Business Pro has ended.',
      big: price,
      say: [
        { text: `Your ${people(staff.used)} and ${places(locations.used)} ` },
        { text: 'keep taking tips', em: true },
        {
          text: full(pro.usage)
            ? '. You can’t add more until you renew.'
            : `. Free includes ${people(staff.limit)} and ${places(locations.limit)}.`,
        },
      ],
      acts,
      slips,
    };
  return {
    ...common,
    state: waiting
      ? 'pending'
      : followed === 'failed'
        ? 'failed'
        : closed
          ? 'closed'
          : 'free',
    hi: 'Room for your whole team.',
    big: price,
    say: [
      { text: 'Bring more staff in and open more places. ' },
      { text: 'Your staff’s tip fees don’t change.', em: true },
    ],
    acts,
    slips,
  };
}

/** Said only once the API says the business is on Pro. */
export function thanksLine(
  name: string,
  pro: Pick<BusinessPro, 'current' | 'next'>,
): string {
  const ends = pro.next?.endsAt ?? pro.current?.endsAt;
  return ends
    ? `Thank you. ${name} is on Business Pro until ${longDateOf(ends)}.`
    : `Thank you. ${name} is on Business Pro.`;
}

/** "Up to 25 of each" on the checkout sheet. */
export function proAllows(): string {
  const { staff, locations } = businessLimits('pro');
  return staff === locations
    ? `Up to ${staff} of each`
    : `Up to ${people(staff)}, ${places(locations)}`;
}

export interface LimitCopy {
  title: string;
  body: string;
  /** `plan`: the Plan screen. `talk`: past Business Pro's own limit. Null: whom to ask is in the words. */
  act: 'plan' | 'talk' | null;
}

/**
 * What stands in place of the form when the plan is full (board BP2). `pro` is the plan read, or null
 * while it hasn't answered: the sentence then leaves out the price or the owner's name.
 */
export function limitCopy({
  kind,
  owner,
  usage,
  pro,
  places: names,
}: {
  kind: 'staff' | 'place';
  owner: boolean;
  usage: BusinessUsage;
  pro: BusinessPro | null;
  /** The open places' names. */
  places: string[];
}): LimitCopy {
  const { used, limit } = kind === 'staff' ? usage.staff : usage.locations;
  if (usage.plan === 'pro')
    return {
      title: `You have ${kind === 'staff' ? people(used) : places(used)}`,
      body: 'That’s the most Business Pro allows. Talk to us if you need more.',
      act: 'talk',
    };
  const title =
    kind === 'staff'
      ? `Free includes ${people(limit)}`
      : `Free includes ${limit === 1 ? 'one place' : places(limit)}`;
  if (!owner)
    return {
      title,
      body: pro?.ownerName
        ? `Ask the owner, ${pro.ownerName}, about Business Pro.`
        : 'Ask the owner about Business Pro.',
      act: null,
    };
  const most = businessLimits('pro');
  if (kind === 'staff')
    return {
      title,
      body: `Business Pro allows up to ${most.staff}${
        pro?.price ? `, for ${formatNaira(pro.price.amountMinor)} a month` : ''
      }. Your ${people(used)} keep working as they are.`,
      act: 'plan',
    };
  return {
    title,
    body: `With Business Pro you can open up to ${most.locations}, each with its own QR code and page. ${
      names.length === 1
        ? `${names[0]} keeps taking tips as it does now.`
        : `Your ${places(names.length)} keep taking tips as they do now.`
    }`,
    act: 'plan',
  };
}

/** The notice on the business home after Business Pro ended. Managers read it without the button. */
export function lapseCopy({
  lapsedAt,
  usage,
  owner,
  pro,
}: {
  lapsedAt: string;
  usage: BusinessUsage;
  owner: boolean;
  pro: BusinessPro | null;
}): { title: string; body: string; act: string | null } {
  const { staff, locations } = usage;
  const canRenew = pro !== null && pro.billingOn && pro.canBuy && pro.price;
  return {
    title: `Business Pro ended on ${longDateOf(lapsedAt)}`,
    body: `Your ${people(staff.used)} and ${places(locations.used)} keep working and taking tips. ${
      !full(usage)
        ? `Free includes ${people(staff.limit)} and ${places(locations.limit)}.`
        : owner
          ? 'Until you renew, you can’t add more.'
          : 'Until the owner renews, you can’t add more.'
    }`,
    act: !owner
      ? null
      : canRenew
        ? `Renew · ${formatNaira(canRenew.amountMinor)}`
        : 'See Business Pro',
  };
}
