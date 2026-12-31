import type {
  BusinessBalance,
  BusinessCodes,
  BusinessDetail,
  BusinessNoteTag,
  BusinessNoteView,
  BusinessPro,
  BusinessShareRow,
  BusinessWeek,
  InvitationRow,
  LocationInsights,
  ManagerRow,
  MemberRow,
  MemberWeek,
  OwnPayoutDestinationState,
  WithdrawalQuoteResponse,
  WithdrawalRow,
} from '@tipme/contracts';
import {
  BUSINESS_LIMITS,
  lagosDateOf,
  lagosWeekRange,
  shareStartsAt,
} from '@tipme/domain';
import { currentWeek, stepWeek } from '@/lib/business/insights-api';
import { answerFrom, type MadeUpAnswer, type MadeUpPart } from '../answer';
import recorded from '../data/business.json';
import quoted from '../data/me.json';
import { weeksSince } from '../dates';
import { onRecord } from './tips';
import { withdraw } from './withdraw';

// Mama Put Lekki, the business Adaeze also runs: two places, six people, a week of tips. What
// is changed on Work (work.ts) shows here too, and the other way round. All of it is made up.

export const DAY = 86_400_000;
export const BUSINESS = recorded[
  '/v1/me/businesses/80d4c081-3bc7-402a-88ab-2dbcde1b8e71'
].data as BusinessDetail;
const ADMIRALTY = '5c95cbdd-04ea-4b85-bea8-c4d239c6c10f';
const YABA = '888ee8a3-2596-4419-b280-7e2aae6f2ebd';
export const ADAEZE = '95be926c-b6ef-4b55-b3ad-e810c18915ff';
const ZURI = '68d1ba1c-214a-4148-b16f-5e6741ecbc0e';
const idOf = (n: number) =>
  `68d1ba1c-214a-4148-b16f-${String(n).padStart(12, '0')}`;
const [CHINEDU, HALIMA, FEMI, BLESSING] = [idOf(3), idOf(4), idOf(5), idOf(6)];

/** `sharesAmounts`: they let the business see what they made. */
type Person = {
  id: string;
  handle: string;
  name: string;
  photo: boolean;
  place: string;
  onSince: number | null;
  sharesAmounts: boolean;
  tips: number;
  notes: number;
  /** What an ordinary tip leaves them. */
  each: number;
};
type Share = {
  id: string;
  /** The business's percent. */
  percent: number;
  startsOn: string;
  by: 'business' | 'member';
  state: 'proposed' | 'scheduled' | 'in_force';
};
export type MadeUpNote = {
  id: string;
  who: string;
  weeksAgo: number;
  weekday: number;
  tags: BusinessNoteTag[];
  body?: string;
  reported: boolean;
};

const HOUR = 3_600_000;
const startOn = () => lagosDateOf(shareStartsAt(new Date()));
const fresh = () => ({
  detail: {
    ...BUSINESS,
    contact: { name: 'Adaeze Okon', email: 'adaeze@example.com' },
    appliedAt: '2026-09-07T09:12:00.000Z',
    locations: BUSINESS.locations.map((place) =>
      place.id === YABA
        ? { ...place, address: '14 Herbert Macaulay Way, Lagos' }
        : place,
    ),
  } as BusinessDetail,
  people: [
    [ADAEZE, 'adaeze', 'Adaeze', ADMIRALTY, null, false, 9, 3, 2_850],
    [ZURI, 'zuri', 'Zuri', ADMIRALTY, 3, true, 12, 5, 2_900],
    [CHINEDU, 'chinedu', 'Chinedu', ADMIRALTY, 2, true, 7, 3, 2_180],
    [HALIMA, 'halima', 'Halima', ADMIRALTY, null, false, 4, 0, 1_900],
    [FEMI, 'femi', 'Femi', YABA, 4, false, 8, 3, 2_360],
    [BLESSING, 'blessing', 'Blessing', YABA, null, false, 5, 3, 1_950],
  ].map(
    ([id, handle, name, place, on, sharesAmounts, tips, notes, each]) =>
      ({
        id,
        handle,
        name,
        photo: true,
        place,
        onSince: on === null ? null : Date.now() - Number(on) * HOUR,
        sharesAmounts,
        tips,
        notes,
        each,
      }) as Person,
  ),
  invitations: [
    {
      id: idOf(101),
      kind: 'staff',
      locationId: YABA,
      target: 'email',
      email: 'tunde@example.com',
      state: 'open',
      expiresAt: onRecord(Date.now() + 5 * DAY),
    },
  ] as InvitationRow[],
  managers: [
    { managerId: idOf(201), role: 'owner', name: 'Adaeze Okon', you: true },
    {
      managerId: idOf(202),
      role: 'location_manager',
      locationId: YABA,
      name: 'Ngozi Bello',
      you: false,
    },
  ] as ManagerRow[],
  shares: new Map<string, Share>([
    [
      ZURI,
      {
        id: idOf(301),
        percent: 10,
        startsOn: '2026-11-01',
        by: 'business',
        state: 'in_force',
      },
    ],
    [
      ADAEZE,
      {
        id: idOf(302),
        percent: 10,
        startsOn: startOn(),
        by: 'business',
        state: 'proposed',
      },
    ],
    [
      FEMI,
      {
        id: idOf(303),
        percent: 10,
        startsOn: startOn(),
        by: 'member',
        state: 'proposed',
      },
    ],
  ]),
  notes: (
    [
      [ADAEZE, 0, 1, ['extra_mile'], 'She kept our table when we ran late.'],
      // The end of the week is always still to come, so this one is today's.
      [ZURI, 0, 6, ['friendly', 'fast'], 'Best service we have had in Lekki.'],
      [FEMI, 0, 0, ['friendly'], undefined],
      [CHINEDU, 1, 4, ['fast'], 'Drinks came before we finished sitting down.'],
      [
        ADAEZE,
        1,
        5,
        ['great_advice'],
        'Told us to try the ofada. She was right.',
      ],
      [BLESSING, 1, 6, ['made_my_day'], 'She sang for my mother’s birthday.'],
    ] as const
  ).map(([who, weeksAgo, weekday, tags, body], i): MadeUpNote => ({
    id: idOf(401 + i),
    who,
    weeksAgo,
    weekday,
    tags: [...tags],
    body,
    reported: false,
  })),
  takenMinor: 0n,
  outs: [
    { minor: 6_000_000, daysAgo: 6 },
    { minor: 4_200_000, daysAgo: 20 },
  ].map(({ minor, daysAgo }, i): WithdrawalRow => {
    const at = onRecord(Date.now() - daysAgo * DAY);
    return {
      payoutId: idOf(500 + i),
      requestedAt: at,
      paidAt: at,
      currency: 'NGN',
      amountMinor: String(minor),
      state: 'sent',
      bank: { bankName: 'Pretend bank', last4: '4417' },
      parts: null,
    };
  }),
  bank: {
    bankName: 'Pretend bank',
    last4: '4417',
    status: 'usable' as const,
    accountName: 'MAMA PUT LEKKI',
  },
  /** When withdrawals to a changed bank start, or 0. */
  opens: 0,
});

/** What the business is now; Work reads and changes the same one. */
export let mama = fresh();
export const change = (next: Partial<typeof mama>) => {
  mama = { ...mama, ...next };
};
export const changePerson = (id: string, next: Partial<Person>) =>
  change({
    people: mama.people.map((one) =>
      one.id === id ? { ...one, ...next } : one,
    ),
  });
let made = 0;
export const newId = () => idOf(900 + (made += 1));

export const NOT_FOUND: MadeUpAnswer = {
  status: 404,
  error: { code: 'NOT_FOUND' },
};
export const NOTHING: MadeUpAnswer = { data: null };

/** A real date, as the recorded answers would have it. */
export const dateOnRecord = (date: string) =>
  onRecord(`${date}T12:00:00.000Z`).slice(0, 10);

/* ---------- the week ---------- */

/** Weeks since `week`, up to `most`; the business joined 16 weeks before the recording. */
const MOST = 16;
function weeksBack(week: string): number {
  let at = currentWeek();
  for (let back = 0; back < MOST; back += 1) {
    if (at === week) return back;
    at = stepWeek(at, -1);
  }
  return MOST;
}
function weekOnRecord(week: string): string {
  let at = week;
  for (let i = weeksSince(new Date()); i > 0; i -= 1) at = stepWeek(at, -1);
  return at;
}
const BUSY = [1, 1.2, 0.8, 1.1, 0.7, 0.9, 1.3, 0.6];
const busyness = (back: number) =>
  back >= MOST ? 0 : (BUSY[back % BUSY.length] ?? 1);
const tipsOf = (person: Person, back: number) =>
  Math.round(person.tips * busyness(back));
const minorOf = (person: Person, back: number) =>
  tipsOf(person, back) * person.each * 100;
const shows = (person: Person, back: number) =>
  person.sharesAmounts && tipsOf(person, back) >= 3;
const at = (place: string) => mama.people.filter((one) => one.place === place);
const sum = (numbers: number[]) => numbers.reduce((all, one) => all + one, 0);

function insights(locationId: string, week: string): LocationInsights {
  const back = weeksBack(week);
  const people = at(locationId);
  const n = sum(people.map((one) => tipsOf(one, back)));
  return {
    week: weekOnRecord(week),
    locationId,
    tips: { n },
    people: people.map((one): MemberWeek => ({
      memberId: one.id,
      shownName: one.name,
      left: false,
      tips: { n: tipsOf(one, back) },
      notes: { n: back < MOST ? one.notes : 0 },
      tags: {
        friendly: { n: back < MOST ? one.notes : 0 },
        fast: { n: 0 },
        extra_mile: { n: 0 },
        great_advice: { n: 0 },
        made_my_day: { n: 0 },
      },
      ...(shows(one, back) ? { amountMinor: String(minorOf(one, back)) } : {}),
    })),
    ...(n >= 3
      ? {
          busiest: { day: 5, fromHour: 19, toHour: 21 },
          topTag: { tag: 'friendly', percent: 46 },
        }
      : {}),
  };
}
/** The last midnight in Lagos, which is an hour ahead of UTC. */
const lagosMidnight = () =>
  new Date(Math.floor((Date.now() + HOUR) / DAY) * DAY - HOUR).toISOString();
/** How much of a week each day is, Monday first: Saturday is the busiest. */
const SHARE = [9, 12, 8, 14, 22, 27, 8];
/** Each day of a week that is over, and what it brought: together, all there is. */
function daysOf(week: string, total: number): BusinessWeek['days'] {
  const from = lagosWeekRange(week)!.from.getTime();
  const over = SHARE.filter(
    (_, i) => from + (i + 1) * DAY <= Date.parse(lagosMidnight()),
  );
  let left = total;
  return over.map((share, i) => {
    const minor =
      i === over.length - 1
        ? left
        : Math.round((total * share) / sum(over) / 5000) * 5000;
    left -= minor;
    // Any hour of the day, for the day it is on record.
    const date = onRecord(from + (i + 0.5) * DAY).slice(0, 10);
    return { from: date, date, totalMinor: String(minor) };
  });
}
function weekMoney(week: string): BusinessWeek {
  const back = weeksBack(week);
  const places = mama.detail.locations.filter((place) => !place.closed);
  // One private person at a place would be told by what is left once the others are taken away.
  const alone = places.some(
    (place) => at(place.id).filter((one) => !shows(one, back)).length === 1,
  );
  const total = sum(mama.people.map((one) => tipsOf(one, back)));
  return {
    week: weekOnRecord(week),
    total:
      total < 3
        ? { fewerThan: 3 }
        : {
            totalMinor: String(
              sum(mama.people.map((one) => minorOf(one, back))),
            ),
          },
    countedTo:
      back === 0
        ? lagosMidnight()
        : onRecord(lagosWeekRange(week)!.to.getTime()),
    days:
      total < 3
        ? []
        : daysOf(week, sum(mama.people.map((one) => minorOf(one, back)))),
    places: places.map((place) => {
      const n = sum(at(place.id).map((one) => tipsOf(one, back)));
      return {
        locationId: place.id,
        tips: { n },
        amount:
          alone || n < 3
            ? { hidden: true }
            : {
                totalMinor: String(
                  sum(at(place.id).map((one) => minorOf(one, back))),
                ),
              },
      };
    }),
  };
}

/** The day a note was left: its weekday that week, or today if that is still to come. */
export function noteDate({ weeksAgo, weekday }: MadeUpNote): string {
  const now = Date.now();
  const monday = now - ((new Date(now).getUTCDay() + 6) % 7) * DAY;
  return onRecord(Math.min(now, monday + (weekday - weeksAgo * 7) * DAY)).slice(
    0,
    10,
  );
}
const noteFor = (note: MadeUpNote): BusinessNoteView => ({
  tipId: note.id,
  shownName: mama.people.find((one) => one.id === note.who)?.name ?? '',
  date: noteDate(note),
  tags: note.tags,
  body: note.body,
  reported: note.reported,
});

/* ---------- people, places and shares ---------- */

const usage = () => ({
  plan: 'pro' as const,
  staff: {
    used:
      mama.people.length +
      mama.invitations.filter((one) => one.kind === 'staff').length,
    limit: BUSINESS_LIMITS.pro.staff,
  },
  locations: {
    used: mama.detail.locations.filter((place) => !place.closed).length,
    limit: BUSINESS_LIMITS.pro.locations,
  },
});
const detail = (): MadeUpAnswer => ({
  data: {
    ...mama.detail,
    plan: 'pro',
    usage: usage(),
  } satisfies BusinessDetail,
});
const memberRow = (one: Person): MemberRow => ({
  memberId: one.id,
  profileHandle: one.handle,
  shownName: one.name,
  showPhoto: one.photo,
  onShift: one.onSince !== null,
  joinedAt: '2026-09-14T10:00:00.000Z',
  locationId: one.place,
});
const codes = (): BusinessCodes => {
  const { slug, name, locations } = mama.detail;
  const open = locations.filter((place) => !place.closed);
  return {
    business: { name, slug },
    location: open.map((place) => ({
      locationId: place.id,
      slug: place.slug,
      name: place.name,
      path: `/b/${slug}/${place.slug}?src=qr`,
    })),
    staff: open.flatMap((place) =>
      at(place.id).map((one) => ({
        memberId: one.id,
        locationId: place.id,
        shownName: one.name,
        path: `/b/${slug}/${place.slug}/${one.handle}?src=qr`,
      })),
    ),
  };
};
function shareRow({ id, name }: Person): BusinessShareRow {
  const share = mama.shares.get(id);
  if (!share) return { memberId: id, shownName: name, state: 'no_change' };
  return {
    agreementId: share.id,
    memberId: id,
    shownName: name,
    // One accepted and one still waiting look the same: the business sees it on the day.
    state: share.state === 'in_force' ? 'in_force' : 'pending',
    businessPercent: share.percent,
    startsOn: dateOnRecord(share.startsOn),
    ...(share.state === 'in_force' ? {} : { proposedBy: share.by }),
  };
}
export const setShare = (memberId: string, share: Share | null) => {
  const shares = new Map(mama.shares);
  if (share) shares.set(memberId, share);
  else shares.delete(memberId);
  change({ shares });
};
export const newShare = (
  percent: number,
  by: Share['by'],
  state: Share['state'] = 'proposed',
): Share => ({ id: newId(), percent, startsOn: startOn(), by, state });

/** A shift begun or ended, from either side. */
export function shift(memberId: string, on: boolean): MadeUpAnswer {
  const person = mama.people.find((one) => one.id === memberId);
  if (!person) return NOT_FOUND;
  const onSince = on ? (person.onSince ?? Date.now()) : null;
  changePerson(memberId, { onSince });
  return {
    data: {
      onShift: on,
      ...(onSince === null ? {} : { startedAt: onRecord(onSince) }),
    },
  };
}

/* ---------- the plan and the money ---------- */

const pro = (): BusinessPro => ({
  ...(recorded['/v1/me/businesses/80d4c081-3bc7-402a-88ab-2dbcde1b8e71/pro']
    .data as BusinessPro),
  plan: 'pro',
  usage: usage(),
  current: {
    startsAt: onRecord(Date.now() - 12 * DAY),
    endsAt: onRecord(Date.now() + 18 * DAY),
    graceEndsAt: onRecord(Date.now() + 25 * DAY),
    paidBy: 'card',
  },
  billingOn: true,
});
const READY_MINOR = 3_865_000n;
const leftMinor = () => READY_MINOR - mama.takenMinor;
const balance = (): BusinessBalance => ({
  businessId: BUSINESS.id,
  currency: 'NGN',
  balanceMinor: String(leftMinor()),
  canWithdraw: true,
  onTheWayMinor: '420000',
  heldBackMinor: '0',
  minWithdrawalMinor: '200000',
  payoutAccount: 'ready',
});
const quote = (): WithdrawalQuoteResponse => {
  const left = String(leftMinor());
  if (mama.opens > Date.now())
    return {
      state: 'destination_pending',
      reason: 'new_bank',
      until: onRecord(mama.opens),
      inReview: false,
    };
  return {
    ...(quoted['/v1/me/withdrawal-quote'].data as WithdrawalQuoteResponse),
    withdrawableMinor: left,
    ledgerMinor: left,
    capsMinor: [left],
    destination: { bankName: mama.bank.bankName, last4: mama.bank.last4 },
  } as WithdrawalQuoteResponse;
};
/** What Withdraw's part says: the person's PIN and the banks are the same ones. */
async function fromWithdraw<T>(path: string): Promise<T> {
  const response = await answerFrom([withdraw], path);
  return ((await response.json()) as { data: T }).data;
}
async function send(body: Record<string, unknown>): Promise<MadeUpAnswer> {
  const pin = await fromWithdraw<{ set: boolean }>('/v1/me/withdrawal-pin');
  if (!pin.set)
    return { status: 409, error: { code: 'WITHDRAWAL_PIN_NOT_SET' } };
  const amount = BigInt(String(body.amountMinor));
  if (amount > leftMinor())
    return { status: 409, error: { code: 'INSUFFICIENT_BALANCE' } };
  const payoutId = newId();
  const { bankName, last4 } = mama.bank;
  change({
    takenMinor: mama.takenMinor + amount,
    outs: [
      {
        payoutId,
        requestedAt: onRecord(Date.now()),
        paidAt: null,
        currency: 'NGN',
        amountMinor: String(amount),
        state: 'requested',
        bank: { bankName, last4 },
        parts: null,
      },
      ...mama.outs,
    ],
  });
  return {
    data: { payoutId, status: 'requested', groupId: null, parts: [] },
  };
}
const emailed = (data: unknown): MadeUpAnswer => {
  return { data };
};

/* ---------- the answers ---------- */

const BASE = `/v1/me/businesses/${BUSINESS.id}`;
const under = (rest: string) => new RegExp(`^${BASE}${rest}$`);
const ID = '/([0-9a-f-]+)';

export const business: MadeUpPart = {
  routes: [
    ['GET', under(''), detail],
    [
      'PATCH',
      under(''),
      ({ body }) => {
        const { contactName, contactEmail, contactPhone } = body;
        change({
          detail: {
            ...mama.detail,
            contact: {
              name: String(contactName),
              email: String(contactEmail),
              ...(contactPhone ? { phone: String(contactPhone) } : {}),
            },
          },
        });
        return detail();
      },
    ],
    [
      'POST',
      under('/locations'),
      ({ body }) => {
        const place = {
          id: newId(),
          slug: String(body.slug),
          name: String(body.name),
          address: String(body.address),
          closed: false,
        };
        const missing = (['name', 'slug', 'address'] as const).filter(
          (field) => !place[field].trim(),
        );
        if (missing.length > 0)
          return {
            status: 400,
            error: { code: 'VALIDATION_FAILED', fields: missing },
          };
        change({
          detail: {
            ...mama.detail,
            locations: [...mama.detail.locations, place],
          },
        });
        return detail();
      },
    ],
    [
      'PATCH',
      under(`/locations${ID}`),
      ({ match, body }) => {
        change({
          detail: {
            ...mama.detail,
            locations: mama.detail.locations.map((place) =>
              place.id === match[1]
                ? {
                    ...place,
                    name: String(body.name),
                    address: String(body.address),
                  }
                : place,
            ),
          },
        });
        return detail();
      },
    ],
    [
      'POST',
      under(`/locations${ID}/close`),
      ({ match }) => {
        change({
          detail: {
            ...mama.detail,
            locations: mama.detail.locations.map((place) =>
              place.id === match[1] ? { ...place, closed: true } : place,
            ),
          },
        });
        return detail();
      },
    ],
    ['GET', under('/codes'), () => ({ data: codes() })],

    ['GET', under('/members'), () => ({ data: mama.people.map(memberRow) })],
    [
      'POST',
      under(`/members${ID}/remove`),
      ({ match }) => {
        change({ people: mama.people.filter((one) => one.id !== match[1]) });
        return NOTHING;
      },
    ],
    [
      'POST',
      under(`/members${ID}/shift/(start|end)`),
      ({ match }) => shift(match[1] ?? '', match[2] === 'start'),
    ],
    ['GET', under('/managers'), () => ({ data: mama.managers })],
    [
      'POST',
      under(`/managers${ID}/remove`),
      ({ match }) => {
        const row = mama.managers.find((one) => one.managerId === match[1]);
        if (row?.you)
          return { status: 409, error: { code: 'BUSINESS_LAST_OWNER' } };
        change({
          managers: mama.managers.filter((one) => one.managerId !== match[1]),
        });
        return NOTHING;
      },
    ],

    ['GET', under('/invitations'), () => ({ data: mama.invitations })],
    [
      'GET',
      under('/invitees'),
      ({ query }) => {
        const q = (query.get('q') ?? '').toLowerCase();
        return {
          data: [
            { handle: 'kemi', displayName: 'Kemi Adebayo' },
            { handle: 'emeka', displayName: 'Emeka Nwosu' },
            { handle: 'amina', displayName: 'Amina Sule' },
          ].filter(({ handle }) => q.length > 1 && handle.startsWith(q)),
        };
      },
    ],
    [
      'POST',
      under('/invitations/owner-code'),
      () => emailed({ sent: true, to: 'a•••••@example.com' }),
    ],
    [
      'POST',
      under('/invitations'),
      ({ body }) => {
        const target = body.target as
          | { kind: 'email'; email: string }
          | { kind: 'user'; handle: string }
          | { kind: 'link' };
        const row: InvitationRow = {
          id: newId(),
          kind: body.kind as InvitationRow['kind'],
          ...(body.role ? { role: body.role as InvitationRow['role'] } : {}),
          ...(body.locationId ? { locationId: String(body.locationId) } : {}),
          target: target.kind,
          ...('email' in target ? { email: target.email } : {}),
          ...('handle' in target ? { handle: target.handle } : {}),
          state: 'open',
          expiresAt: onRecord(Date.now() + 7 * DAY),
        };
        change({ invitations: [...mama.invitations, row] });
        return {
          data: {
            id: row.id,
            ...(target.kind === 'link'
              ? { link: '/dashboard/work#join=DEMODEMODEMODEMO' }
              : {}),
          },
        };
      },
    ],
    [
      'POST',
      under(`/invitations${ID}/revoke`),
      ({ match }) => {
        change({
          invitations: mama.invitations.filter((one) => one.id !== match[1]),
        });
        return NOTHING;
      },
    ],

    ['GET', under('/shares'), () => ({ data: mama.people.map(shareRow) })],
    [
      'POST',
      under('/shares'),
      ({ body }) => {
        const person = mama.people.find((one) => one.id === body.memberId);
        if (!person) return NOT_FOUND;
        setShare(
          person.id,
          newShare(Number(body.businessBps) / 100, 'business'),
        );
        return { data: shareRow(person) };
      },
    ],
    [
      'POST',
      under(`/shares${ID}/(accept|decline)`),
      ({ match }) => {
        const person = mama.people.find(
          (one) => mama.shares.get(one.id)?.id === match[1],
        );
        const share = person && mama.shares.get(person.id);
        if (!share) return { status: 409, error: { code: 'SHARE_NOT_OPEN' } };
        setShare(
          person.id,
          match[2] === 'accept'
            ? { ...share, by: 'business', state: 'scheduled' }
            : null,
        );
        return { data: shareRow(person) };
      },
    ],

    [
      'GET',
      under('/insights'),
      ({ query }) => ({
        data: insights(
          query.get('locationId') ?? '',
          query.get('week') ?? currentWeek(),
        ),
      }),
    ],
    [
      'GET',
      under('/week'),
      ({ query }) => ({ data: weekMoney(query.get('week') ?? currentWeek()) }),
    ],
    [
      'GET',
      under('/notes'),
      ({ query }) => {
        const back = weeksBack(query.get('week') ?? currentWeek());
        const place = query.get('locationId');
        return {
          data: mama.notes
            .filter(
              (note) =>
                note.weeksAgo === back &&
                mama.people.some(
                  (one) =>
                    one.id === note.who && (!place || one.place === place),
                ),
            )
            .map(noteFor),
        };
      },
    ],
    [
      'POST',
      under(`/notes${ID}/report`),
      ({ match }) => {
        // The business stops seeing it at once.
        change({
          notes: mama.notes.map((note) =>
            note.id === match[1]
              ? { ...note, reported: true, body: undefined }
              : note,
          ),
        });
        return NOTHING;
      },
    ],

    ['GET', under('/pro'), () => ({ data: pro() })],
    ['GET', under('/balance'), () => ({ data: balance() })],
    ['GET', under('/withdrawal-quote'), () => ({ data: quote() })],
    ['POST', under('/withdrawals'), ({ body }) => send(body)],
    [
      'GET',
      under('/withdrawals'),
      () => ({ data: { items: mama.outs, nextCursor: null } }),
    ],
    [
      'GET',
      under('/payout-destination'),
      () => ({
        data: {
          destination: mama.bank,
          bankChangesFrom: null,
        } satisfies OwnPayoutDestinationState,
      }),
    ],
    ['POST', under('/payout-destination/code'), () => emailed({ sent: true })],
    [
      'POST',
      under('/payout-destination/resolve'),
      () => ({ data: { resolved: true, accountName: mama.bank.accountName } }),
    ],
    [
      'PUT',
      under('/payout-destination'),
      async ({ body }) => {
        const banks =
          await fromWithdraw<{ code: string; name: string }[]>(
            '/v1/payout-banks',
          );
        change({
          bank: {
            ...mama.bank,
            bankName:
              banks.find(({ code }) => code === body.bankCode)?.name ??
              mama.bank.bankName,
            last4: String(body.accountNumber).slice(-4),
          },
          opens: Date.now() + DAY,
        });
        return { data: mama.bank };
      },
    ],
  ],
  reset: () => {
    mama = fresh();
  },
};
