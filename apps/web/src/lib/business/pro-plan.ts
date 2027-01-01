import type {
  BusinessFreeLimits,
  BusinessPro,
  BusinessStatus,
  BusinessUsage,
  ManagerRole,
  ProPurchase,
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

/** What the payment this browser is following came to; null when it follows none, or the plan says it. */
export type FollowedPayment = 'confirming' | 'gave-up' | 'failed' | 'expired';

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
  /** Null: the title says it all. */
  body: string | null;
  acts: { kind: 'continue' | 'check-again'; label: string }[];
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
/** What the API counts against the staff limit: the people who joined and the open invitations. */
const spots = (n: number) => `${n} staff ${n === 1 ? 'spot' : 'spots'}`;
const places = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`;

/** Free's limits touch this business, now or once they start; null when nobody is or would be paused. */
const limited = (free: BusinessFreeLimits | undefined) =>
  free?.overLimit ? free : null;
/** "3 staff at one place": who Free lets take tips. */
const covered = (free: BusinessFreeLimits) =>
  `${people(free.staffLimit)} at ${free.locationLimit === 1 ? 'one place' : places(free.locationLimit)}`;
/** After Business Pro ended, for a business over what Free covers (owner, 24 Dec 2026). */
function pausedLine(free: BusinessFreeLimits): string {
  const stays = 'Everyone is still on your team.';
  if (!free.applies)
    return `${free.startsAt ? `From ${longDateOf(free.startsAt)}` : 'Soon'}, only ${covered(free)} can take tips here. ${stays}`;
  const staff = free.pausedMemberIds.length;
  const who =
    staff > 0
      ? `${staff} of your staff`
      : `${free.pausedLocationIds.length} of your places`;
  return `Free covers ${covered(free)}, so ${who} can’t take tips here now. ${stays}`;
}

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

/** Each line went up only once its part was built (board batch 49). */
const EXTRAS = [
  { title: 'A report every month', line: 'And your accountant can get it' },
  { title: 'Your own look for customers', line: 'Cover, colour and welcome' },
  { title: 'More to print', line: 'Folding cards, stickers and your colour' },
];

function stampsOf(
  on: boolean,
  extras = false,
): NonNullable<PlanView['stamps']> {
  const label = on ? 'Unlocked' : 'Unlocks';
  const free = businessLimits('free');
  const pro = businessLimits('pro');
  return [
    { label, title: people(pro.staff), line: `Free has ${free.staff}` },
    {
      label,
      title: places(pro.locations),
      line: `Free has ${free.locations}${extras ? '' : '. Each has its own page and QR code'}`,
    },
    ...(extras ? EXTRAS.map((extra) => ({ label, ...extra })) : []),
    {
      label,
      title: 'More for developers',
      line: 'Higher limits for the TipMe API',
    },
  ];
}

function usageOf(
  { plan, staff, locations }: BusinessUsage,
  free?: BusinessFreeLimits,
): PlanView['usage'] {
  const paused = limited(free) !== null;
  const over = ({ used, limit }: typeof staff, who: string) =>
    plan === 'free' && used > limit
      ? `${paused ? '' : `${who} working. `}You can’t add more on Free.`
      : null;
  const staffOver = over(staff, 'Everyone keeps');
  return [
    {
      label: 'Staff',
      ...staff,
      note: `Includes open invitations.${staffOver ? ` ${staffOver}` : ''}`,
    },
    {
      label: 'Places',
      ...locations,
      note: over(locations, `All ${locations.used} keep`),
    },
  ];
}

/**
 * How a payment ended, once the plan is read again: forgotten when the paid months changed since (another
 * tab or another owner paid), since "your plan hasn’t changed" is then untrue.
 */
export function keptOutcome(
  outcome: FollowedPayment | null,
  before: Pick<BusinessPro, 'plan' | 'current' | 'next'> | null,
  now: Pick<BusinessPro, 'plan' | 'current' | 'next'>,
): FollowedPayment | null {
  const same =
    before === null ||
    (before.plan === now.plan &&
      before.current?.endsAt === now.current?.endsAt &&
      before.next?.endsAt === now.next?.endsAt);
  return same ? outcome : null;
}

/**
 * How a followed payment ended, for the notice beside the plan. PAID and REVIEW are said by the plan
 * itself. An automatic charge that was refused is said once, as the refused card; one paid `byHand`
 * is always said.
 */
export function endedAs(
  status: ProPurchase['status'] | null,
  { byHand, refused }: { byHand: boolean; refused: boolean },
): FollowedPayment | null {
  if (status === 'EXPIRED') return 'expired';
  return status === 'FAILED' && (byHand || !refused) ? 'failed' : null;
}

/** How a payment stands, beside the plan it hasn't changed. */
function paymentSlip(
  followed: FollowedPayment | null,
  pro: BusinessPro,
  onPro: boolean,
  canContinue: boolean,
): PlanSlip | null {
  const goOn: PlanSlip['acts'] = canContinue
    ? [{ kind: 'continue', label: 'Continue to payment' }]
    : [];
  // Whoever pays an open purchase that saves a card has their own card renewed: said before they do.
  const renews =
    canContinue && pro.openPurchase?.startsAutoRenew
      ? ` Paying by card also turns on auto-renew. It renews every month from the card you pay with, at the current price${
          pro.price ? ` (${formatNaira(pro.price.amountMinor)} today)` : ''
        }. You can turn it off any time.`
      : '';
  switch (followed) {
    case 'gave-up':
      return {
        id: 'gave-up',
        tone: 'unsure',
        title: 'We haven’t heard back about your payment yet',
        body: `Our payment partner hasn’t confirmed it. Your plan changes only once they do.${renews}`,
        acts: [...goOn, { kind: 'check-again', label: 'Check again' }],
      };
    case 'failed':
      return {
        id: 'failed',
        tone: 'error',
        title: 'The payment didn’t go through',
        body: 'Your plan hasn’t changed. You can try again.',
        acts: [],
      };
    case 'expired':
      return {
        id: 'expired',
        tone: 'error',
        title: 'This payment timed out',
        body: 'Your plan hasn’t changed. You can start again.',
        acts: [],
      };
    default:
  }
  if (followed !== 'confirming' && !pro.openPurchase) return null;
  return {
    id: 'pending',
    tone: 'waiting',
    title: 'We’re confirming your payment',
    body: `This page updates by itself. ${
      onPro ? 'Your next month' : 'Business Pro'
    } starts only once the payment is confirmed.${renews}`,
    acts: goOn,
  };
}

/** A location manager: the plan, the limits and whom to ask. Never a price, a purchase or a button to buy. */
function managerView(
  name: string,
  pro: BusinessPro,
  offline: PlanSlip[],
  now: number,
  free: BusinessFreeLimits | undefined,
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
    usage: usageOf(pro.usage, free),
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
            ? `It has used ${spots(used)}, including invitations, and Free allows ${limit}. `
            : `It has used ${used === limit ? 'all' : `${used} of the`} ${spots(limit)} on Free, including invitations. `,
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
  free,
  extras,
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
  /** The business's Free limits, only while business_free_limits is on. */
  free?: BusinessFreeLimits;
  /** business_pro_extras is on. */
  extras?: boolean;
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
          acts: [],
        },
      ];
  if (role !== 'owner') return managerView(name, pro, offline, now, free);

  const onPro = pro.plan === 'pro';
  const grace = onPro && graceOn(pro.current, now);
  const ended = !onPro && pro.lapsedAt !== null;
  const closed = !pro.billingOn || pro.price === null;
  const followedSlip = paymentSlip(followed, pro, onPro, resumeHref !== null);
  const waiting =
    followedSlip?.id === 'pending' || followedSlip?.id === 'gave-up';
  // Money was taken and a person is checking it: nothing more is asked for or charged until then.
  const review = pro.paymentUnderReview;
  const canPay = !closed && pro.canBuy && !review;
  // The card won't be tried again for this month, so this says it and the month is paid by hand.
  const refused = onPro && pro.autoRenew.refused;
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
  const slips: PlanSlip[] = [...offline];
  if (review)
    slips.push({
      id: 'review',
      tone: 'unsure',
      title: 'We’re checking a payment',
      body: 'Something about it needs a person to look, so you can’t start another one yet. We’ll email you when it’s sorted.',
      acts: [],
    });
  if (followedSlip) slips.push(followedSlip);
  if (refused && !waiting)
    slips.push({
      id: 'refused',
      tone: 'error',
      title: 'The saved card was refused',
      body: `We won’t try it again for this month.${
        canPay
          ? ` ${grace ? 'Renew it' : 'Pay for next month'} yourself to keep Business Pro.`
          : ''
      }`,
      acts: [],
    });
  const over = limited(free);
  const common = {
    stamps: stampsOf(onPro, extras),
    usage: usageOf(pro.usage, free),
  };

  if (onPro && !grace) {
    const paidUntil = pro.next?.endsAt ?? pro.current?.endsAt ?? null;
    // A renewal runs only while buying is on and the business is verified, and never again for a month
    // whose card was refused.
    const renews = pro.autoRenew.on && canPay && !refused;
    // "A saved card pays a day before each month ends" (BusinessPro.autoRenew).
    const renewsAt = paidUntil ? Date.parse(paidUntil) - DAY_MS : 0;
    const after = !pro.autoRenew.on
      ? ' It doesn’t renew by itself.'
      : refused
        ? ''
        : renews
          ? ' It renews from the saved card.'
          : closed
            ? ' It may not renew by itself while buying is switched off.'
            : review
              ? ' It won’t renew by itself while we’re checking a payment.'
              : status === 'suspended'
                ? ` It won’t renew while TipMe has paused ${name}.`
                : ` It won’t renew until TipMe has verified ${name}.`;
    const say: Say = !paidUntil
      ? []
      : renews && pro.price && renewsAt > now
        ? [
            { text: 'Renews on ' },
            { text: longDateOf(new Date(renewsAt).toISOString()), em: true },
            {
              text: ` for ${formatNaira(pro.price.amountMinor)}, from the saved card.`,
            },
          ]
        : [
            { text: 'Paid until ' },
            { text: longDateOf(paidUntil), em: true },
            { text: `.${after}` },
          ];
    const acts: PlanAct[] = [];
    if (canPay && !pro.next && !waiting && (!pro.autoRenew.on || refused))
      acts.push(act('buy', 'Pay for next month'));
    if (pro.autoRenew.on)
      acts.push(
        act(
          'stop-renewing',
          'Turn off auto-renew',
          acts.length ? 'outline' : 'white',
        ),
      );
    acts.push(act('staff', 'See staff', acts.length ? 'outline' : 'white'));
    return {
      ...common,
      state: pro.autoRenew.on ? 'auto' : 'on',
      hi: `${name} is on Pro.`,
      big: { kind: 'word', text: 'On.' },
      say,
      acts,
      slips,
    };
  }

  // Free, ended, or in the days to pay: a month can be bought here.
  const acts: PlanAct[] = waiting
    ? []
    : closed
      ? [act('ask', 'Ask for Business Pro')]
      : !canPay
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
      body: null,
      acts: [],
    });
  else if (!waiting && !pro.canBuy)
    slips.push(
      status === 'suspended'
        ? {
            id: 'paused',
            tone: 'waiting',
            title: `TipMe has paused ${name}`,
            body: 'You can get Business Pro once it’s open again.',
            acts: [],
          }
        : {
            id: 'unverified',
            tone: 'waiting',
            title: 'You can’t get Business Pro yet',
            body: `You can once TipMe has verified ${name}.`,
            acts: [],
          },
    );
  if (grace && pro.current && !closed)
    slips.push({
      id: 'grace',
      tone: 'waiting',
      title: `${review ? 'The days to pay end on' : 'Pay by'} ${longDateOf(pro.current.graceEndsAt)}`,
      body: over
        ? `After that ${name} goes back to Free, and only ${covered(over)} can take tips here. Nobody leaves your team.`
        : `After that ${name} goes back to Free. Nobody is removed and nothing is deleted.`,
      acts: [],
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
      say: over
        ? [{ text: pausedLine(over) }]
        : [
            { text: `Your staff and ${places(locations.used)} ` },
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

/** `#plan` for a business this person can't open (a link kept from before they were removed). */
export const PLAN_MISSING = {
  title: 'We can’t find this business.',
  body: 'It isn’t one you manage. You may have been removed from it, or be signed in to a different account.',
  act: 'See your businesses',
};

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
  /** `plan`: the Plan screen. Null: nothing here to press for more. */
  act: 'plan' | null;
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
  free,
}: {
  kind: 'staff' | 'place';
  owner: boolean;
  usage: BusinessUsage;
  pro: BusinessPro | null;
  /** The open places' names. */
  places: string[];
  free?: BusinessFreeLimits;
}): LimitCopy {
  const { used, limit } = kind === 'staff' ? usage.staff : usage.locations;
  if (usage.plan === 'pro')
    return {
      title:
        kind === 'staff'
          ? `All ${spots(used)} are used`
          : `You have ${places(used)}`,
      body:
        kind === 'staff'
          ? `That includes open invitations, and it’s the most Business Pro allows.${
              owner
                ? ' You can still invite an owner or a location manager.'
                : ''
            }`
          : 'That’s the most Business Pro allows.',
      act: null,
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
      }. ${used} of ${spots(limit)} are used, including invitations. Everyone on your team stays.`,
      act: 'plan',
    };
  return {
    title,
    body: `With Business Pro you can open up to ${most.locations}, each with its own QR code and page.${
      limited(free)
        ? ''
        : names.length === 1
          ? ` ${names[0]} keeps taking tips as it does now.`
          : ` Your ${places(names.length)} keep taking tips as they do now.`
    }`,
    act: 'plan',
  };
}

/** The typed email this tab kept. `pro`: undefined while the plan is read, null when it couldn't be. */
export function keptLine(
  email: string,
  act: LimitCopy['act'],
  pro: BusinessPro | null | undefined,
): string {
  const kept = `We’ve kept ${email}.`;
  if (pro === undefined) return kept;
  const canUpgrade =
    act === 'plan' && pro?.billingOn && pro.canBuy && pro.price !== null;
  return `${kept} You can send the invitation ${
    canUpgrade ? 'after you upgrade' : 'once there’s room'
  }.`;
}

/** The notice on the business home after Business Pro ended. Managers read it without the button. */
export function lapseCopy({
  lapsedAt,
  usage,
  owner,
  pro,
  free,
}: {
  lapsedAt: string;
  usage: BusinessUsage;
  owner: boolean;
  pro: BusinessPro | null;
  free?: BusinessFreeLimits;
}): { title: string; body: string; act: string | null } {
  const over = limited(free);
  const { staff, locations } = usage;
  const canRenew =
    pro !== null &&
    pro.billingOn &&
    pro.canBuy &&
    !pro.paymentUnderReview &&
    pro.price;
  return {
    title: `Business Pro ended on ${longDateOf(lapsedAt)}`,
    body: over
      ? pausedLine(over)
      : `Your staff and ${places(locations.used)} keep working and taking tips. ${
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
