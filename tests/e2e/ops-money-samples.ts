import type {
  OpsMoney,
  OpsMoneyPartner,
  OpsTransactionDetail,
  OpsTransactionKind,
  OpsTransactionParty,
  OpsTransactionRow,
  OpsTransactionsPage,
} from '../../packages/contracts/src';

// The made-up people of board batch 54 (design-review/screens/built/ops/money54.js), as the API would
// answer about them, so the built screens can be read beside the approved ones. Nobody here is real.

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** A Lagos time in the days around 2 January 2027, as the API sends it. */
const at = (day: string, time: string) =>
  new Date(`${day}T${time}:00+01:00`).toISOString();
const TODAY = '2027-01-02';
/** "Now" on the board: 2 January 2027, 09:45 in Lagos. */
export const NOW_54 = new Date(at(TODAY, '09:45'));
const naira = (amount: number) => String(amount * 100);

const person = (
  n: number,
  name: string,
  handle: string,
): OpsTransactionParty => ({
  kind: 'person',
  name,
  handle,
  money: { userId: id(n) },
});
export const WHO = {
  adaeze: person(1, 'Adaeze Okon', 'adaeze'),
  tunde: person(2, 'Tunde Bello', 'tundecuts'),
  halima: person(3, 'Halima Sani', 'halima'),
  chidi: person(4, 'Chidi Okafor', 'chidi'),
  ngozi: person(5, 'Ngozi Eze', 'ngozi'),
  kemi: person(6, 'Kemi Lawal', 'kemi'),
  bola: person(7, 'Bola Ige', 'bola'),
  long: person(
    8,
    'Oluwaseun Adebayo-Williams Okonkwo Catering and Events',
    'oluwaseun_adebayo_williams_ok',
  ),
  chilli: {
    kind: 'business',
    name: 'The Yellow Chilli',
    handle: null,
    money: { businessId: id(9) },
  },
  chapel: {
    kind: 'organisation',
    name: 'Grace Chapel',
    handle: null,
    money: null,
  },
} satisfies Record<string, OpsTransactionParty>;

type Row<K extends OpsTransactionKind> = Extract<
  OpsTransactionRow,
  { kind: K }
>;
const tip = (
  n: number,
  party: OpsTransactionParty,
  amount: number,
  state: Row<'tips'>['state'],
  method: Row<'tips'>['method'],
  when: string,
): Row<'tips'> => ({
  kind: 'tips',
  id: id(100 + n),
  party,
  amountMinor: naira(amount),
  state,
  method,
  at: when,
});
const out = (
  n: number,
  party: OpsTransactionParty,
  amount: number,
  state: Row<'withdrawals'>['state'],
  bank: [string, string],
  when: string,
  refusedCode: string | null = null,
): Row<'withdrawals'> => ({
  kind: 'withdrawals',
  id: id(200 + n),
  party,
  amountMinor: naira(amount),
  state,
  refusedCode,
  bank: { bankName: bank[0], last4: bank[1] },
  at: when,
});
const back = (
  n: number,
  party: OpsTransactionParty,
  what: 'tip' | 'pro',
  amount: number,
  state: Row<'refunds'>['state'],
  when: string,
): Row<'refunds'> => ({
  kind: 'refunds',
  id: id(300 + n),
  party,
  what,
  amountMinor: naira(amount),
  state,
  at: when,
});
const pro = (
  n: number,
  party: OpsTransactionParty,
  state: Row<'pro'>['state'],
  method: Row<'pro'>['method'],
  endsAt: string | null,
): Row<'pro'> => ({
  kind: 'pro',
  id: id(400 + n),
  party,
  amountMinor: naira(5000),
  state,
  method,
  endsAt,
  at: at('2027-01-01', '12:00'),
});

const TIPS = [
  tip(1, WHO.adaeze, 5000, 'paid', 'card', at(TODAY, '09:42')),
  tip(2, WHO.tunde, 2000, 'paid', 'bank_transfer', at(TODAY, '09:31')),
  tip(3, WHO.halima, 10000, 'checking', 'bank_transfer', at(TODAY, '09:18')),
  tip(4, WHO.chidi, 1500, 'unpaid', null, at(TODAY, '09:05')),
  tip(5, WHO.ngozi, 3000, 'failed', 'card', at(TODAY, '08:50')),
  tip(6, WHO.kemi, 20000, 'paid', 'card', at('2027-01-01', '21:10')),
];
const WITHDRAWALS = [
  out(1, WHO.tunde, 18000, 'sending', ['GTBank', '4821'], at(TODAY, '09:40')),
  out(
    2,
    WHO.kemi,
    30000,
    'waiting',
    ['Zenith Bank', '1190'],
    at(TODAY, '09:38'),
  ),
  out(
    3,
    WHO.chidi,
    15000,
    'failed',
    ['Opay', '7304'],
    at(TODAY, '08:12'),
    'BANK_NOT_IN_NAIRA',
  ),
  out(
    4,
    WHO.chilli,
    120000,
    'paid',
    ['Access Bank', '6602'],
    at('2027-01-01', '18:20'),
  ),
  out(
    5,
    WHO.adaeze,
    25000,
    'paid',
    ['GTBank', '0457'],
    at('2027-01-01', '17:03'),
  ),
  out(
    6,
    WHO.bola,
    6000,
    'returned',
    ['Kuda', '9918'],
    at('2026-12-31', '11:47'),
  ),
];
const REFUNDS = [
  back(1, WHO.adaeze, 'tip', 4750, 'sending', at(TODAY, '08:30')),
  back(2, WHO.ngozi, 'pro', 5000, 'asked', at(TODAY, '08:04')),
  back(3, WHO.tunde, 'tip', 1940, 'refunded', at('2026-12-30', '14:12')),
  back(4, WHO.chidi, 'pro', 5000, 'failed', at('2026-12-29', '10:26')),
];
const FEB = at('2027-02-01', '12:00');
const PRO = [
  pro(1, WHO.kemi, 'paid', 'saved_card', FEB),
  pro(2, WHO.chilli, 'paid', 'card', FEB),
  pro(3, WHO.tunde, 'paid', 'balance', FEB),
  pro(4, WHO.halima, 'failed', 'saved_card', at('2027-01-08', '12:00')),
  pro(5, WHO.chapel, 'checking', 'bank_transfer', null),
];
const listOf = (
  kind: OpsTransactionKind,
  items: OpsTransactionRow[],
  head: [number, number, number, number],
): OpsTransactionsPage => ({
  kind,
  head: {
    amountMinor: naira(head[0]),
    count: head[1],
    checking: head[2],
    failed: head[3],
  },
  items,
  total: items.length,
  page: 1,
  perPage: 25,
});
export const LISTS: Record<OpsTransactionKind, OpsTransactionsPage> = {
  tips: listOf('tips', TIPS, [7000, 2, 1, 0]),
  withdrawals: listOf('withdrawals', WITHDRAWALS, [48000, 2, 0, 1]),
  refunds: listOf('refunds', REFUNDS, [9750, 2, 0, 0]),
  pro: listOf('pro', PRO, [15000, 3, 1, 1]),
};
export const NO_TIPS = listOf('tips', [], [0, 0, 0, 0]);
/** The longest name and a large amount, in every row. */
export const LONG_TIPS: OpsTransactionsPage = {
  ...listOf(
    'tips',
    TIPS.map((row) => ({
      ...row,
      party: WHO.long,
      amountMinor: naira(1234567),
    })),
    [1234567, 6, 0, 0],
  ),
  total: 1234567,
};

/** What the sheet reads for each of the four kinds. */
export const DETAILS: Record<OpsTransactionKind, OpsTransactionDetail> = {
  tips: {
    ...TIPS[0]!,
    referenceTail: '8C41D7',
    steps: [
      { what: 'started', at: at(TODAY, '09:41') },
      { what: 'paid', at: at(TODAY, '09:42') },
      { what: 'added', at: at(TODAY, '09:42') },
    ],
    collection: 'collect',
    feeMinor: naira(250),
    netMinor: naira(4750),
    appFeeMinor: '0',
    businessShare: null,
    arriving: { readyAt: at('2027-01-03', '09:42'), needsBank: false },
    fromAbroad: false,
  },
  withdrawals: {
    ...WITHDRAWALS[2]!,
    referenceTail: '2F90BE',
    steps: [
      { what: 'asked', at: at(TODAY, '08:12') },
      { what: 'failed', at: at(TODAY, '08:12') },
    ],
    feeMinor: naira(50),
    feePaidBy: 'user',
  },
  refunds: {
    ...REFUNDS[0]!,
    referenceTail: 'B7713A',
    steps: [],
    ofId: TIPS[0]!.id,
    ofAmountMinor: naira(5000),
    keptMinor: naira(250),
    reason: 'The supporter tipped the wrong person and wrote to support.',
    askedBy: 's•••@example.com',
    approvedBy: 'o•••@example.com',
    approvedAt: at(TODAY, '08:30'),
  },
  pro: {
    ...PRO[0]!,
    referenceTail: '55E20C',
    steps: [],
    startsAt: at('2027-01-01', '12:00'),
    refund: null,
    refundable: true,
  },
};

const sums = (over: Partial<Record<keyof OpsMoney['sums'], number>>) => {
  const all = {
    inMinor: 0,
    feesMinor: 0,
    sharedMinor: 0,
    givenBackMinor: 0,
    withdrawnMinor: 0,
    sendingMinor: 0,
    withdrawalFeesMinor: 0,
    proMinor: 0,
    otherMinor: 0,
    nowMinor: 0,
    ...over,
  };
  return Object.fromEntries(
    Object.entries(all).map(([key, value]) => [key, naira(value)]),
  ) as unknown as OpsMoney['sums'];
};
const FINE: OpsMoney = {
  owner: {
    kind: 'person',
    name: 'Adaeze Okon',
    handle: 'adaeze',
    profileId: id(51),
    businessId: null,
    plan: 'free',
    collection: 'collect',
  },
  readyMinor: naira(31050),
  arrivingMinor: naira(12000),
  onHoldMinor: '0',
  checks: [
    {
      key: 'money',
      ok: true,
      why: 'ready',
      amountMinor: naira(31050),
      minimumMinor: naira(500),
    },
    { key: 'bank', ok: true, why: 'saved', until: null },
    { key: 'pin', ok: true, why: 'set', until: null },
    { key: 'hold', ok: true, why: 'none', at: null, issueId: null },
    { key: 'switch', ok: true },
  ],
  sums: sums({
    inMinor: 240000,
    feesMinor: 12000,
    givenBackMinor: 4750,
    withdrawnMinor: 180000,
    withdrawalFeesMinor: 200,
    nowMinor: 43050,
  }),
  latest: [TIPS[0]!, REFUNDS[0]!, WITHDRAWALS[4]!],
  account: { ready: true },
  bank: {
    bankName: 'GTBank',
    last4: '0457',
    status: 'usable',
    nameCheck: 'matched',
    savedAt: at('2026-12-03', '10:00'),
  },
};
const MATCHING: OpsMoneyPartner = {
  checkedAt: NOW_54.toISOString(),
  reading: {
    amountMinor: naira(31050),
    settlingMinor: '0',
    promisedMinor: '0',
    gapMinor: '0',
    matches: true,
    paysOut: true,
    country: 'NG',
    bankCurrency: 'NGN',
  },
};
const check = (
  money: OpsMoney,
  ...changed: OpsMoney['checks']
): OpsMoney['checks'] =>
  money.checks.map(
    (one) => changed.find((other) => other.key === one.key) ?? one,
  );
const NEVER: OpsMoney = {
  ...FINE,
  owner: { ...FINE.owner, name: 'Ngozi Eze', handle: 'ngozi' },
  readyMinor: '0',
  arrivingMinor: '0',
  checks: check(
    FINE,
    {
      key: 'money',
      ok: false,
      why: 'never_tipped',
      amountMinor: '0',
      minimumMinor: naira(500),
    },
    { key: 'bank', ok: false, why: 'none', until: null },
  ),
  sums: sums({}),
  latest: [],
  account: null,
  bank: null,
};

type Person = { money: OpsMoney; partner: OpsMoneyPartner | null };
/** One person's or business's money, in each state the board drew. */
export const PEOPLE: Record<
  | 'fine'
  | 'cant'
  | 'nobank'
  | 'never'
  | 'mismatch'
  | 'silent'
  | 'stopped'
  | 'business',
  Person
> = {
  fine: { money: FINE, partner: MATCHING },
  cant: {
    money: {
      ...FINE,
      owner: {
        ...FINE.owner,
        name: 'Chidi Okafor',
        handle: 'chidi',
        collection: 'direct',
      },
      readyMinor: naira(38000),
      arrivingMinor: '0',
      checks: check(FINE, {
        key: 'money',
        ok: true,
        why: 'ready',
        amountMinor: naira(38000),
        minimumMinor: naira(500),
      }),
      sums: sums({ inMinor: 40000, feesMinor: 2000, nowMinor: 38000 }),
      latest: [
        WITHDRAWALS[2]!,
        tip(11, WHO.chidi, 10000, 'paid', 'card', at('2026-12-28', '16:20')),
      ],
      bank: {
        bankName: 'Opay',
        last4: '7304',
        status: 'usable',
        nameCheck: null,
        savedAt: at('2026-12-14', '10:00'),
      },
    },
    partner: {
      ...MATCHING,
      reading: {
        ...MATCHING.reading!,
        amountMinor: naira(38000),
        country: 'US',
        bankCurrency: 'USD',
      },
    },
  },
  nobank: {
    money: {
      ...NEVER,
      owner: { ...FINE.owner, name: 'Halima Sani', handle: 'halima' },
      arrivingMinor: naira(17100),
      checks: check(
        NEVER,
        {
          key: 'money',
          ok: false,
          why: 'needs_bank',
          amountMinor: '0',
          minimumMinor: naira(500),
        },
        { key: 'bank', ok: false, why: 'none', until: null },
      ),
      sums: sums({ inMinor: 18000, feesMinor: 900, nowMinor: 17100 }),
      latest: [TIPS[2]!],
    },
    partner: null,
  },
  never: { money: NEVER, partner: null },
  mismatch: {
    money: FINE,
    partner: {
      ...MATCHING,
      reading: {
        ...MATCHING.reading!,
        amountMinor: naira(29850),
        gapMinor: naira(1200),
        matches: false,
      },
    },
  },
  silent: {
    money: FINE,
    partner: { checkedAt: NOW_54.toISOString(), reading: null },
  },
  stopped: {
    money: {
      ...FINE,
      checks: check(FINE, {
        key: 'hold',
        ok: false,
        why: 'staff',
        at: at('2027-01-01', '19:30'),
        issueId: id(61),
      }),
    },
    partner: MATCHING,
  },
  business: {
    money: {
      ...FINE,
      owner: {
        kind: 'business',
        name: 'The Yellow Chilli',
        handle: null,
        profileId: null,
        businessId: id(9),
        plan: 'pro',
        collection: null,
      },
      readyMinor: naira(100000),
      arrivingMinor: naira(27800),
      checks: check(FINE, {
        key: 'money',
        ok: true,
        why: 'ready',
        amountMinor: naira(100000),
        minimumMinor: naira(500),
      }),
      sums: sums({
        inMinor: 608000,
        withdrawnMinor: 480000,
        withdrawalFeesMinor: 200,
        nowMinor: 127800,
      }),
      latest: [WITHDRAWALS[3]!, PRO[1]!],
      bank: {
        ...FINE.bank!,
        bankName: 'Access Bank',
        last4: '6602',
        savedAt: at('2026-12-09', '10:00'),
      },
    },
    partner: {
      ...MATCHING,
      reading: { ...MATCHING.reading!, amountMinor: naira(100000) },
    },
  },
};
