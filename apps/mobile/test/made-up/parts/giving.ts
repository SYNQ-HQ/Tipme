import type {
  GiftDetailWithSettlement,
  GiftRow,
  GiftStatus,
  GivingAdminRow,
  GivingAuditRow,
  GivingBranchRow,
  GivingCategoryRow,
  GivingInvitationRow,
  GivingOrganisationDetail,
  GivingOverview,
  GivingPro,
  OrganisationSettlement,
  OrganisationWithdrawalRow,
  WithdrawalQuoteResponse,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import type { MadeUpAnswer, MadeUpPart } from '../answer';
import { weeksSince } from '../dates';

// Grace Chapel Lekki, a made-up church that Adaeze Okon runs on Giving Pro.
const ID = 'a1c0de00-0000-4000-8000-000000000001';
const uuid = (kind: number, n: number) =>
  `a1c0de0${kind}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const naira = (amount: number) => String(amount * 100);

const ORGANISATION: GivingOrganisationDetail = {
  id: ID,
  slug: 'grace-chapel-lekki',
  name: 'Grace Chapel Lekki',
  type: 'church',
  status: 'verified',
  verification: 'approved',
  plan: 'pro',
  branchesOn: true,
  askName: true,
  otherAsksPurpose: true,
  weeklySummary: true,
  quickPicksMinor: [naira(2000), naira(5000), naira(10000)],
  description: 'A family church in Lekki, with branches in Ajah and Yaba.',
  contact: {
    name: 'Adaeze Okon',
    email: 'adaeze@example.com',
    phone: '+2348030000000',
  },
  logoPath: null,
  coverPath: null,
  studioStyle: 'classic',
  studioAccent: null,
  role: 'owner',
  links: { page: '/give/grace-chapel-lekki' },
};
const category = (
  n: number,
  name: string,
  icon: GivingCategoryRow['icon'],
  more: Partial<GivingCategoryRow> = {},
): GivingCategoryRow => ({
  id: uuid(1, n),
  slug: name.toLowerCase().replaceAll(' ', '-'),
  name,
  icon,
  position: n,
  hidden: false,
  archived: false,
  ...more,
});
const CATEGORIES: GivingCategoryRow[] = [
  category(1, 'Tithes', 'coins'),
  category(2, 'Offerings', 'gift'),
  category(3, 'Thanksgiving', 'sparkles'),
  category(4, 'Building fund', 'building'),
  category(5, 'Welfare', 'heart'),
];
const BRANCHES: GivingBranchRow[] = [
  {
    id: uuid(2, 1),
    slug: 'lekki',
    name: 'Lekki',
    city: 'Lagos',
    closed: false,
  },
  { id: uuid(2, 2), slug: 'ajah', name: 'Ajah', city: 'Lagos', closed: false },
  { id: uuid(2, 3), slug: 'yaba', name: 'Yaba', city: 'Lagos', closed: false },
];
const ADMINS: GivingAdminRow[] = [
  {
    adminId: uuid(3, 1),
    role: 'owner',
    name: 'Adaeze Okon',
    you: true,
    joinedAt: '2026-10-05T09:00:00.000Z',
    mayWithdraw: false,
  },
  {
    adminId: uuid(3, 2),
    role: 'hq_admin',
    name: 'Chinedu Obi',
    you: false,
    joinedAt: '2026-10-06T10:20:00.000Z',
    mayWithdraw: true,
  },
  {
    adminId: uuid(3, 3),
    role: 'branch_admin',
    branchId: uuid(2, 2),
    name: 'Tobi Lawal',
    you: false,
    joinedAt: '2026-10-19T15:45:00.000Z',
    mayWithdraw: false,
  },
  {
    adminId: uuid(3, 4),
    role: 'finance',
    name: 'Halima Yusuf',
    you: false,
    joinedAt: '2026-11-02T08:05:00.000Z',
    mayWithdraw: false,
  },
];
const INVITATIONS: GivingInvitationRow[] = [
  {
    id: uuid(4, 1),
    role: 'viewer',
    target: 'email',
    email: 'funmi.bello@example.com',
    state: 'open',
    expiresAt: '2027-01-03T12:00:00.000Z',
  },
];

/** When, what for, which branch, naira, who. */
type Told = [
  at: string,
  category: number,
  branch: number,
  amount: number,
  giver: string,
  more?: {
    status?: GiftStatus;
    link?: true;
    bank?: true;
    note?: string;
    for?: string;
    contact?: string;
  },
];
const TOLD: Told[] = [
  [
    '2026-12-27T11:42:00',
    1,
    1,
    50000,
    'Emeka Nwosu',
    { bank: true, contact: 'emeka.nwosu@example.com' },
  ],
  [
    '2026-12-27T11:05:00',
    2,
    1,
    5000,
    'Bola Adewale',
    { note: 'Thank you for the choir today.' },
  ],
  ['2026-12-27T10:51:00', 2, 2, 2000, 'Guest'],
  [
    '2026-12-27T10:47:00',
    3,
    1,
    20000,
    'Ngozi Eze',
    { note: 'For a safe delivery.' },
  ],
  [
    '2026-12-27T10:12:00',
    4,
    3,
    10000,
    'Guest',
    { status: 'pending', bank: true },
  ],
  ['2026-12-27T09:30:00', 1, 2, 35000, 'Kunle Ojo', { bank: true }],
  [
    '2026-12-25T12:20:00',
    3,
    1,
    100000,
    'The Danjuma family',
    { link: true, note: 'Merry Christmas to everyone at Grace Chapel.' },
  ],
  [
    '2026-12-25T11:16:00',
    5,
    1,
    15000,
    'Aisha Bello',
    { for: 'Food for the Christmas visit' },
  ],
  ['2026-12-25T10:58:00', 2, 3, 3000, 'Guest'],
  [
    '2026-12-23T18:04:00',
    4,
    1,
    50000,
    'Ifeanyi Okafor',
    { link: true, bank: true, contact: 'ifeanyi@example.com' },
  ],
  ['2026-12-20T11:33:00', 1, 1, 45000, 'Emeka Nwosu', { bank: true }],
  ['2026-12-20T11:02:00', 2, 1, 5000, 'Bola Adewale'],
  ['2026-12-20T10:40:00', 2, 2, 1000, 'Guest', { status: 'failed' }],
  ['2026-12-20T10:22:00', 1, 3, 30000, 'Sade Akin'],
  ['2026-12-16T19:10:00', 5, 1, 10000, 'Guest', { link: true }],
  ['2026-12-13T11:25:00', 1, 1, 50000, 'Emeka Nwosu', { bank: true }],
  ['2026-12-13T11:01:00', 3, 2, 12000, 'Kunle Ojo', { note: 'New job.' }],
  ['2026-12-13T10:36:00', 2, 1, 2500, 'Guest'],
  ['2026-12-06T11:48:00', 1, 1, 40000, 'Ngozi Eze'],
  ['2026-12-06T10:55:00', 4, 1, 25000, 'Musa Ibrahim', { bank: true }],
  ['2026-12-06T10:31:00', 2, 3, 5000, 'Sade Akin', { status: 'refunded' }],
  ['2026-11-29T11:20:00', 1, 1, 50000, 'Emeka Nwosu', { bank: true }],
  ['2026-11-29T10:44:00', 2, 2, 2000, 'Guest'],
  ['2026-11-22T11:09:00', 3, 1, 30000, 'Aisha Bello', { link: true }],
  ['2026-11-15T11:13:00', 1, 3, 25000, 'Sade Akin'],
  ['2026-11-08T10:50:00', 5, 1, 7500, 'Bola Adewale'],
];
const DIGITS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const reference = (n: number) =>
  [7, 13]
    .map((step) =>
      Array.from(
        { length: 4 },
        (_, i) => DIGITS[(n * step + i * (step + n) + 5) % DIGITS.length],
      ).join(''),
    )
    .join('-');
const feeOf = (minor: string) => ((BigInt(minor) * 25n) / 1000n).toString();
const taken = (minor: string) =>
  (BigInt(minor) - BigInt(feeOf(minor))).toString();
/** A gift is in the balance the next morning; the newest day's are still on their way. */
const NEWEST = '2026-12-27';
const settled = (day: string) => day < NEWEST;
type Gift = GiftDetailWithSettlement & { categoryId: string; branchId: string };
const GIFTS: Gift[] = TOLD.map(([at, c, b, amount, giver, more = {}], i) => {
  const createdAt = `${at}.000Z`;
  const status = more.status ?? 'successful';
  const amountMinor = naira(amount);
  const paid = status === 'successful' || status === 'refunded';
  const arrived = status === 'successful' && settled(at);
  return {
    id: uuid(5, i + 1),
    reference: `TMG-${reference(i + 1)}`,
    createdAt,
    category: CATEGORIES[c - 1]!.name,
    categoryId: uuid(1, c),
    branch: BRANCHES[b - 1]!.name,
    branchId: uuid(2, b),
    amountMinor,
    status,
    giver,
    method: more.bank ? 'bank_transfer' : 'card',
    source: more.link ? 'link' : 'qr',
    note: more.note ?? null,
    purposeNote: more.for ?? null,
    contact: more.contact ?? null,
    contactVisible: true,
    timeline: { received: createdAt, verified: paid ? createdAt : null },
    settlement: {
      feeMinor: feeOf(amountMinor),
      organisationMinor: taken(amountMinor),
      paidOutAt: arrived
        ? new Date(Date.parse(createdAt) + 24 * 3_600_000).toISOString()
        : null,
      paidOutTo: arrived ? 'account' : null,
    },
  };
});
const sum = (all: readonly string[]) =>
  all.reduce((total, one) => total + BigInt(one), 0n).toString();
const paidGifts = GIFTS.filter((gift) => gift.status === 'successful');

const WITHDRAWALS: OrganisationWithdrawalRow[] = (
  [
    ['2026-12-21T09:15:00.000Z', 150000, 'WDX4T9'],
    ['2026-12-07T08:40:00.000Z', 100000, 'QN82HC'],
  ] as const
).map(([createdAt, amount, code], i) => ({
  groupId: uuid(6, i + 1),
  reference: `TMW-${code}`,
  createdAt,
  amountMinor: naira(amount),
  feeMinor: naira(50),
  parts: [{ amountMinor: naira(amount), status: 'paid' }],
  status: 'paid',
}));
const BANK = {
  bankName: 'Zenith Bank',
  last4: '4821',
  nameCheck: 'matched' as const,
  heldUntil: null,
  settingUp: false,
};
const held = sum(
  paidGifts
    .filter((gift) => !gift.settlement.paidOutAt)
    .map((gift) => gift.settlement.organisationMinor),
);
const inAccount = (
  BigInt(sum(paidGifts.map((gift) => gift.settlement.organisationMinor))) -
  BigInt(held) -
  WITHDRAWALS.reduce(
    (total, one) => total + BigInt(one.amountMinor) + BigInt(one.feeMinor),
    0n,
  )
).toString();
const SETTLEMENT: OrganisationSettlement = {
  scope: 'organisation',
  totals: {
    givenMinor: sum(paidGifts.map((gift) => gift.amountMinor)),
    giftFeesMinor: sum(paidGifts.map((gift) => gift.settlement.feeMinor)),
    withdrawalFeesMinor: sum(WITHDRAWALS.map((one) => one.feeMinor)),
    paidOutMinor: sum(WITHDRAWALS.map((one) => one.amountMinor)),
    pending: {
      heldMinor: held,
      inAccountMinor: inAccount,
      inWithdrawalMinor: '0',
    },
  },
  differences: [],
};
const QUOTE: WithdrawalQuoteResponse = {
  state: 'ready',
  withdrawableMinor: inAccount,
  ledgerMinor: inAccount,
  providerMinor: inAccount,
  feeMinor: naira(50),
  capsMinor: [inAccount],
  partial: false,
  bankDetailsNeeded: false,
  heldElsewhere: false,
  feePaidBy: 'user',
  ordinalToday: 1,
  freePerDay: 0,
  destination: { bankName: BANK.bankName, last4: BANK.last4 },
  limitRoomMinor: null,
  inReview: false,
};
const PRO: GivingPro = {
  plan: 'pro',
  priceMinor: naira(10000),
  period: {
    startsAt: '2026-12-09T09:00:00.000Z',
    endsAt: '2027-01-09T09:00:00.000Z',
    graceEndsAt: '2027-01-12T09:00:00.000Z',
    status: 'ACTIVE',
  },
  next: null,
  openPurchase: null,
  lapsedAt: null,
  billingOn: true,
};
const AUDIT: GivingAuditRow[] = (
  [
    ['2026-12-27T13:10:00.000Z', 'export.csv', 'Halima Yusuf'],
    ['2026-12-24T16:32:00.000Z', 'category.change', 'Chinedu Obi'],
    ['2026-12-21T09:15:00.000Z', 'giving.withdrawal_requested', 'Adaeze Okon'],
    ['2026-12-09T09:00:00.000Z', 'plan.change', 'Adaeze Okon'],
    ['2026-12-07T08:40:00.000Z', 'giving.withdrawal_requested', 'Chinedu Obi'],
    ['2026-11-02T08:05:00.000Z', 'admin.join', 'Halima Yusuf'],
    ['2026-10-20T11:00:00.000Z', 'look.change', 'Adaeze Okon'],
    ['2026-10-19T14:12:00.000Z', 'branch.add', 'Adaeze Okon'],
    ['2026-10-12T10:00:00.000Z', 'verification.decided', null],
    ['2026-10-05T09:30:00.000Z', 'verification.submit', 'Adaeze Okon'],
  ] as const
).map(([at, action, actor], i) => ({
  id: uuid(7, i + 1),
  action,
  at,
  actor,
  you: actor === 'Adaeze Okon',
  subjectId: null,
}));

let organisation = ORGANISATION;
let categories = CATEGORIES;
let branches = BRANCHES;

const row = ({
  id,
  reference: code,
  createdAt,
  category: name,
  branch,
  amountMinor,
  status,
  giver,
}: Gift): GiftRow => ({
  id,
  reference: code,
  createdAt,
  category: name,
  branch,
  amountMinor,
  status,
  giver,
});
const DAY = 86_400_000;
/** The recorded day a day asked for stands for (dates.ts moves the answers on by whole weeks). */
const recordedDay = (asked: string | null) =>
  asked &&
  new Date(Date.parse(asked) - weeksSince(new Date()) * 7 * DAY)
    .toISOString()
    .slice(0, 10);
const lagosDay = (iso: string) =>
  new Date(Date.parse(iso) + 3_600_000).toISOString().slice(0, 10);
/**
 * Never later than the newest gift. They move on by whole weeks, so on the first days of a month
 * "this month" would hold none.
 */
const firstDay = (asked: string | null) => {
  const day = recordedDay(asked);
  return day && (day < NEWEST ? day : NEWEST);
};
function giftsAsked(query: URLSearchParams): Gift[] {
  const from = firstDay(query.get('from'));
  const to = recordedDay(query.get('to'));
  const words = (query.get('q') ?? '').toUpperCase();
  return GIFTS.filter((gift) => {
    const day = lagosDay(gift.createdAt);
    return (
      (!words || gift.reference.includes(words)) &&
      (!from || day >= from) &&
      (!to || day <= to) &&
      (!query.get('categoryId') ||
        gift.categoryId === query.get('categoryId')) &&
      (!query.get('branchId') || gift.branchId === query.get('branchId')) &&
      (!query.get('status') || gift.status === query.get('status'))
    );
  });
}
const tally = (gifts: readonly Gift[]) => ({
  count: gifts.length,
  totalMinor: sum(gifts.map((gift) => gift.amountMinor)),
});
function overview(query: URLSearchParams): GivingOverview {
  const gifts = giftsAsked(query).filter(
    (gift) => gift.status === 'successful',
  );
  const { totalMinor, count } = tally(gifts);
  const from = Date.parse(firstDay(query.get('from')) ?? '2026-12-01');
  const to = Date.parse(recordedDay(query.get('to')) ?? '2026-12-28');
  const days = Array.from({ length: (to - from) / DAY + 1 }, (_, i) =>
    new Date(from + i * DAY).toISOString().slice(0, 10),
  );
  const largest = <T extends { totalMinor: string; count: number }>(all: T[]) =>
    all
      .filter((one) => one.count > 0)
      .sort((a, b) => Number(BigInt(b.totalMinor) - BigInt(a.totalMinor)));
  return {
    totalMinor,
    count,
    averageMinor: count ? (BigInt(totalMinor) / BigInt(count)).toString() : '0',
    trend: days.map((day) => ({
      day,
      totalMinor: tally(gifts.filter((one) => lagosDay(one.createdAt) === day))
        .totalMinor,
    })),
    byCategory: largest(
      CATEGORIES.map(({ id, name }) => ({
        categoryId: id,
        name,
        ...tally(gifts.filter((gift) => gift.categoryId === id)),
      })),
    ),
    byBranch: organisation.branchesOn
      ? largest(
          BRANCHES.map(({ id, name }) => ({
            branchId: id,
            name,
            ...tally(gifts.filter((gift) => gift.branchId === id)),
          })),
        )
      : null,
    bySource: {
      qr: tally(gifts.filter((gift) => gift.source === 'qr')),
      link: tally(gifts.filter((gift) => gift.source === 'link')),
    },
    byMethod: {
      card: tally(gifts.filter((gift) => gift.method === 'card')),
      bank_transfer: tally(gifts.filter((gift) => gift.method !== 'card')),
    },
    recent: gifts.slice(0, 5).map(row),
  };
}

const MISSING: MadeUpAnswer = { status: 404, error: { code: 'NOT_FOUND' } };
const under = (rest: string) =>
  new RegExp(`^/v1/me/giving/organisations/${ID}${rest}$`);
const settlement = (rest: string) =>
  new RegExp(`^/v1/giving/organisations/${ID}/settlement${rest}$`);
const reads = (path: RegExp, data: () => unknown) =>
  ['GET', path, () => ({ data: data() })] as NonNullable<
    MadeUpPart['routes']
  >[number];

/** Giving: the whole of it reads; purposes, branches, the look and what people are asked can be tried. */
export const giving: MadeUpPart = {
  reads: {
    '/v1/payout-banks': {
      data: [
        { code: '044', name: 'Access Bank' },
        { code: '011', name: 'First Bank of Nigeria' },
        { code: '058', name: 'Guaranty Trust Bank' },
        { code: '50211', name: 'Kuda Bank' },
        { code: '033', name: 'United Bank For Africa' },
        { code: '057', name: 'Zenith Bank' },
      ],
    },
  },
  routes: [
    reads(/^\/v1\/me\/giving-roles$/, () => ({
      organisations: [
        {
          id: ID,
          slug: organisation.slug,
          name: organisation.name,
          role: organisation.role,
          logoPath: null,
        },
      ],
    })),
    reads(under(''), () => organisation),
    ...(['', '/look'] as const).map(
      (path) =>
        [
          'PATCH',
          under(path),
          ({ body }) => {
            const { accent, style, ...rest } = body;
            organisation = {
              ...organisation,
              ...rest,
              ...(typeof style === 'string' ? { studioStyle: style } : {}),
              ...(accent === undefined
                ? {}
                : { studioAccent: accent as string | null }),
            };
            return { data: organisation };
          },
        ] as NonNullable<MadeUpPart['routes']>[number],
    ),
    reads(under('/categories'), () =>
      [...categories].sort((a, b) => a.position - b.position),
    ),
    [
      'POST',
      under('/categories'),
      ({ body }) => {
        const added = category(
          Math.max(...categories.map((one) => one.position)) + 1,
          String(body.name),
          body.icon as GivingCategoryRow['icon'],
          body.branchId ? { branchId: String(body.branchId) } : {},
        );
        categories = [...categories, added];
        return { status: 201, data: added };
      },
    ],
    [
      'PUT',
      under('/categories/order'),
      ({ body }) => {
        const ids = body.ids as string[];
        const places = categories
          .filter((one) => ids.includes(one.id))
          .map((one) => one.position)
          .sort((a, b) => a - b);
        categories = categories.map((one) =>
          ids.includes(one.id)
            ? { ...one, position: places[ids.indexOf(one.id)]! }
            : one,
        );
        return { data: null };
      },
    ],
    [
      'PATCH',
      under('/categories/([\\w-]+)'),
      ({ match, body }) => {
        categories = categories.map((one) =>
          one.id === match[1] ? { ...one, ...body } : one,
        );
        const changed = categories.find((one) => one.id === match[1]);
        return changed ? { data: changed } : MISSING;
      },
    ],
    [
      'POST',
      under('/categories/([\\w-]+)/archive'),
      ({ match }) => {
        categories = categories.map((one) =>
          one.id === match[1] ? { ...one, archived: true } : one,
        );
        return { data: null };
      },
    ],
    reads(under('/branches'), () => branches),
    [
      'PATCH',
      under('/branches/([\\w-]+)'),
      ({ match, body }) => {
        branches = branches.map((one) =>
          one.id === match[1] ? { ...one, ...body } : one,
        );
        const changed = branches.find((one) => one.id === match[1]);
        return changed ? { data: changed } : MISSING;
      },
    ],
    [
      'PUT',
      under('/branches-on'),
      ({ body }) => {
        organisation = { ...organisation, branchesOn: body.on === true };
        return { data: organisation };
      },
    ],
    reads(under('/admins'), () => ADMINS),
    reads(under('/invitations'), () => INVITATIONS),
    ['GET', under('/overview'), ({ query }) => ({ data: overview(query) })],
    [
      'GET',
      under('/gifts'),
      ({ query }) => {
        const found = giftsAsked(query);
        const after = query.get('cursor');
        const start = after
          ? found.findIndex((one) => one.id === after) + 1
          : 0;
        const shown = found.slice(
          start,
          start + Number(query.get('limit') ?? 20),
        );
        return {
          data: {
            rows: shown.map(row),
            next: found.length > start + shown.length ? shown.at(-1)!.id : null,
          },
        };
      },
    ],
    [
      'GET',
      under('/gifts/([\\w-]+)'),
      ({ match }) => {
        const gift = GIFTS.find((one) => one.id === match[1]);
        return gift ? { data: gift } : MISSING;
      },
    ],
    [
      'GET',
      under('/gifts/([\\w-]+)/receipt'),
      ({ match }) => {
        const gift = GIFTS.find((one) => one.id === match[1]);
        if (!gift) return MISSING;
        return {
          data: {
            reference: gift.reference,
            organisation: {
              name: organisation.name,
              slug: organisation.slug,
              logoPath: null,
            },
            branch: gift.branch,
            category: gift.category,
            amountMinor: gift.amountMinor,
            createdAt: gift.createdAt,
            status: gift.status,
            paidVia: GIVING_COPY.paidVia(organisation.name),
          },
        };
      },
    ],
    reads(under('/audit'), () => ({ rows: AUDIT, next: null })),
    reads(under('/pro'), () => PRO),
    reads(under('/pro/keep'), () => ({
      limit: 6,
      categories: [],
      admins: [],
      chosen: false,
      categoriesChosen: false,
      keep: { categoryIds: [], adminId: null },
      paused: { categories: 0, admins: 0 },
    })),
    reads(under('/route'), () => ({
      route: 'collect',
      takingGifts: true,
      notTakingReason: null,
      directAccount: null,
      canSetUp: true,
    })),
    reads(under('/verification'), () => ({
      state: 'approved',
      registeredName: 'Grace Chapel Lekki',
      registrationNumber: 'CAC/IT/104482',
      contactPerson: 'Adaeze Okon',
      authorityNote: null,
      staffNote: null,
      submittedAt: '2026-10-05T09:30:00.000Z',
      documents: [],
      requiredDocuments: [],
      missing: [],
    })),
    reads(settlement(''), () => SETTLEMENT),
    reads(settlement('/withdrawals'), () => ({
      rows: WITHDRAWALS,
      next: null,
    })),
    reads(settlement('/quote'), () => QUOTE),
    reads(settlement('/bank'), () => BANK),
    [
      'GET',
      settlement('/paid-out'),
      ({ query }) => {
        const from = recordedDay(query.get('from')) ?? '';
        const to = recordedDay(query.get('to')) ?? '9';
        return {
          data: {
            paidOutMinor: sum(
              WITHDRAWALS.filter((one) => {
                const day = lagosDay(one.createdAt);
                return day >= from && day <= to;
              }).map((one) => one.amountMinor),
            ),
          },
        };
      },
    ],
    // The code step can be seen; asking for the withdrawal itself is refused, as any change not acted out is.
    ['POST', settlement('/withdrawals/code'), () => ({ data: { sent: true } })],
  ],
  reset: () => {
    organisation = ORGANISATION;
    categories = CATEGORIES;
    branches = BRANCHES;
  },
};
