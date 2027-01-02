import type {
  OpsProRow,
  OpsRefundState,
  OpsTransactionKind,
  OpsTransactionOwner,
  OpsTransactionRow,
  OpsTransactionsHead,
  OpsTransactionStep,
} from '@tipme/contracts';

// Transactions (board batch 54, approved 2 Jan 2027): the screen's state, all of it in the address as
// People's is, and its words. Pure, with types only from outside, so it can be tested alone. The
// names match the API's query (GET /v1/ops/transactions).

const PER_PAGE = [25, 50, 100] as const;
export type TxPerPage = (typeof PER_PAGE)[number];

export const TX_KINDS = ['tips', 'withdrawals', 'refunds', 'pro'] as const;
export const TX_TABS: Record<OpsTransactionKind, string> = {
  tips: 'Tips',
  withdrawals: 'Withdrawals',
  refunds: 'Refunds',
  pro: 'Pro payments',
};

/** Each state in the words staff read, on the tags and in the filters. */
const TIP_WORDS = {
  paid: 'Paid',
  checking: 'Being checked',
  unpaid: 'Not paid yet',
  failed: 'Failed',
  cancelled: 'Cancelled',
} as const;
const WITHDRAWAL_WORDS = {
  waiting: 'Waiting to be sent',
  sending: 'On its way',
  paid: 'Paid',
  failed: 'Failed',
  returned: 'Sent back',
} as const;
export const REFUND_WORDS: Record<OpsRefundState, string> = {
  asked: 'Asked, not sent yet',
  sending: 'With our payment partner',
  unsure: 'Sent, waiting for an answer',
  refunded: 'Refunded',
  failed: 'Failed',
};
const PRO_WORDS = {
  paid: 'Paid',
  checking: 'Being checked',
  unpaid: 'Not paid yet',
  failed: 'Failed',
  expired: 'Expired',
} as const;
const METHOD_WORDS = {
  card: 'Card',
  bank_transfer: 'Bank transfer',
  saved_card: 'Saved card',
  balance: 'TipMe balance',
} as const;
const PLAN_OF: Record<OpsTransactionOwner, string> = {
  person: 'Pro',
  business: 'Business Pro',
  organisation: 'Giving Pro',
  app: 'Pro',
};
const OWNER_WORDS: Record<OpsTransactionOwner, string> = {
  person: 'No page yet',
  business: 'Business',
  organisation: 'Organisation',
  app: 'App',
};

export interface TxFilter {
  /** Its name in the address and the API. */
  key: 'status' | 'method' | 'who' | 'what' | 'plan' | 'ends';
  label: string;
  /** The choice that filters nothing. */
  any: string;
  choices: [value: string, words: string][];
}
const status = (words: Record<string, string>): TxFilter => ({
  key: 'status',
  label: 'Status',
  any: 'Any status',
  choices: Object.entries(words),
});

/** Each list's own filters, in the order the board draws them. */
export const TX_FILTERS: Record<OpsTransactionKind, TxFilter[]> = {
  tips: [
    status(TIP_WORDS),
    {
      key: 'method',
      label: 'Paid with',
      any: 'Card or transfer',
      choices: [
        ['card', 'Card'],
        ['bank_transfer', 'Bank transfer'],
      ],
    },
  ],
  withdrawals: [
    status(WITHDRAWAL_WORDS),
    {
      key: 'who',
      label: 'Who',
      any: 'Everyone',
      choices: [
        ['person', 'People'],
        ['business', 'Businesses'],
        ['organisation', 'Organisations'],
        ['app', 'Apps'],
      ],
    },
  ],
  refunds: [
    status(REFUND_WORDS),
    {
      key: 'what',
      label: 'What',
      any: 'Tips and Pro',
      choices: [
        ['tip', 'Tips'],
        ['pro', 'Pro months'],
      ],
    },
  ],
  pro: [
    {
      key: 'plan',
      label: 'Plan',
      any: 'Every plan',
      choices: [
        ['person', 'Pro'],
        ['business', 'Business Pro'],
        ['organisation', 'Giving Pro'],
      ],
    },
    status(PRO_WORDS),
    {
      key: 'ends',
      label: 'Ends',
      any: 'Ends any time',
      choices: [
        ['soon', 'Ends in 7 days'],
        ['ended', 'Ended in the last 30 days'],
      ],
    },
  ],
};

export interface TxQuery {
  kind: OpsTransactionKind;
  page: number;
  perPage: TxPerPage;
  q: string;
  from: string;
  to: string;
  filters: Partial<Record<TxFilter['key'], string>>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The view an address asks for; anything it can't read is the default, never an error. */
export function readTxQuery(params: URLSearchParams): TxQuery {
  const kind = TX_KINDS.find((known) => known === params.get('kind')) ?? 'tips';
  const page = Number(params.get('page'));
  const perPage = Number(params.get('perPage'));
  const day = (name: string) => {
    const value = params.get(name) ?? '';
    return DAY.test(value) ? value : '';
  };
  const filters: TxQuery['filters'] = {};
  for (const { key, choices } of TX_FILTERS[kind]) {
    const value = params.get(key);
    if (value && choices.some(([known]) => known === value))
      filters[key] = value;
  }
  return {
    kind,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    perPage: PER_PAGE.find((n) => n === perPage) ?? 25,
    q: (params.get('q') ?? '').slice(0, 100),
    from: day('from'),
    to: day('to'),
    filters,
  };
}

function write(state: TxQuery, all: boolean): string {
  const params = new URLSearchParams();
  if (all || state.kind !== 'tips') params.set('kind', state.kind);
  if (all || state.page !== 1) params.set('page', String(state.page));
  if (all || state.perPage !== 25) params.set('perPage', String(state.perPage));
  if (state.q.trim()) params.set('q', state.q.trim());
  // Status is every list's, so it comes first here, whatever order the filters are drawn in.
  const own = TX_FILTERS[state.kind].map(({ key }) => key);
  for (const key of ['status', ...own.filter((k) => k !== 'status')] as const) {
    const value = state.filters[key];
    if (value) params.set(key, value);
  }
  if (state.from) params.set('from', state.from);
  if (state.to) params.set('to', state.to);
  return params.toString();
}

/** The address for a view, defaults left out, in a fixed order. */
export const txSearch = (state: TxQuery) => write(state, false);
/** The same view as the API is asked for it. */
export const txApi = (state: TxQuery) => write(state, true);

/** A change to the view: any change but the page itself starts again from page 1. */
export function withTxChange(
  state: TxQuery,
  change: Partial<TxQuery>,
): TxQuery {
  const next = { ...state, ...change };
  return 'page' in change ? next : { ...next, page: 1 };
}

/** Another list, for the same search and days: its filters are its own. */
export const withTab = (state: TxQuery, kind: OpsTransactionKind): TxQuery => ({
  ...state,
  kind,
  page: 1,
  filters: {},
});

export const txFiltered = (state: TxQuery): boolean =>
  Boolean(state.q.trim() || state.from || state.to) ||
  Object.values(state.filters).some(Boolean);

// ---- Words ----

const count = new Intl.NumberFormat('en-GB');
const many = (n: number, one: string) =>
  `${count.format(n)} ${one}${n === 1 ? '' : 's'}`;
const isAre = (n: number) => (n === 1 ? 'is' : 'are');

const HI: Record<OpsTransactionKind, string> = {
  tips: 'Tips paid today:',
  withdrawals: 'On its way to banks now:',
  refunds: 'Waiting to go back:',
  pro: 'Paid for Pro this month:',
};

/** The words above and below each list's figure. Null is a figure not read yet. */
export function headWords(
  kind: OpsTransactionKind,
  head: OpsTransactionsHead | null,
): { hi: string; say: string } {
  const hi = HI[kind];
  if (!head) return { hi, say: 'Not read yet.' };
  const { count: n, checking, failed } = head;
  if (kind === 'tips') {
    const said = n === 0 ? 'No tips yet today.' : `${many(n, 'tip')}.`;
    return {
      hi,
      say: checking
        ? `${said} ${count.format(checking)} ${n === 0 ? '' : 'more '}${isAre(checking)} being checked.`
        : said,
    };
  }
  if (kind === 'withdrawals') {
    const said =
      n === 0
        ? 'No withdrawals are on their way.'
        : `${many(n, 'withdrawal')}.`;
    return {
      hi,
      say: failed ? `${said} ${count.format(failed)} failed today.` : said,
    };
  }
  if (kind === 'refunds')
    return {
      hi,
      say:
        n === 0
          ? 'No refunds are waiting.'
          : n === 1
            ? '1 refund. It counts as refunded only when our payment partner confirms.'
            : `${many(n, 'refund')}. They count as refunded only when our payment partner confirms.`,
    };
  const said =
    n === 0 ? 'No payments yet this month.' : `${many(n, 'payment')}.`;
  const rest = [
    ...(failed ? [`${count.format(failed)} failed`] : []),
    ...(checking
      ? [`${count.format(checking)} ${isAre(checking)} being checked`]
      : []),
  ].join(' and ');
  return { hi, say: rest ? `${said} ${rest}.` : said };
}

const NAMES: Record<OpsTransactionKind, string> = {
  tips: 'tips',
  withdrawals: 'withdrawals',
  refunds: 'refunds',
  pro: 'Pro payments',
};

export const loadingWords = (kind: OpsTransactionKind) => ({
  say:
    kind === 'tips' ? 'Reading today’s tips.' : `Reading the ${NAMES[kind]}.`,
  line: `Loading ${NAMES[kind]}`,
});

export function emptyWords(
  kind: OpsTransactionKind,
  filtered: boolean,
): { title: string; line: string } {
  if (filtered)
    return {
      title: `No ${NAMES[kind]} match.`,
      line: 'Try a different spelling, or fewer filters.',
    };
  return {
    title: `No ${NAMES[kind]} yet.`,
    line: {
      tips: 'They show here as soon as someone starts to pay.',
      withdrawals: 'They show here as soon as someone asks for one.',
      refunds: 'They show here as soon as one is asked for.',
      pro: 'They show here as soon as someone starts to pay for Pro.',
    }[kind],
  };
}

export const bankWords = (bank: { bankName: string; last4: string }) =>
  `${bank.bankName} ••${bank.last4}`;

export const methodWords = (method: keyof typeof METHOD_WORDS | null) =>
  method ? METHOD_WORDS[method] : '—';

export const proPlanWords = (row: Pick<OpsProRow, 'party'>) =>
  PLAN_OF[row.party.kind];

/** A row's words: its state, whose it is, and how it was paid or where it goes. */
export function rowWords(row: OpsTransactionRow): {
  status: string;
  who: string;
  with?: string;
  plan?: string;
} {
  const who = row.party.handle
    ? `@${row.party.handle}`
    : OWNER_WORDS[row.party.kind];
  switch (row.kind) {
    case 'tips':
      return {
        status: TIP_WORDS[row.state],
        who,
        with: methodWords(row.method),
      };
    case 'withdrawals':
      return {
        status: WITHDRAWAL_WORDS[row.state],
        who,
        with: row.bank ? bankWords(row.bank) : '—',
      };
    case 'refunds':
      return { status: REFUND_WORDS[row.state], who };
    case 'pro':
      return {
        status: PRO_WORDS[row.state],
        who,
        with: methodWords(row.method),
        plan: proPlanWords(row),
      };
  }
}

export type TxTone = 'ok' | 'warn' | 'bad' | 'p' | 'plain';
const TONES: Record<string, TxTone> = {
  Paid: 'ok',
  Refunded: 'ok',
  Approved: 'ok',
  Ready: 'ok',
  Matched: 'ok',
  Matches: 'ok',
  Failed: 'bad',
  'Sent back': 'bad',
  'Doesn’t match': 'bad',
  No: 'bad',
  'Turned down': 'bad',
  'On its way': 'p',
  'With our payment partner': 'p',
  'Being checked': 'warn',
  'Waiting to be sent': 'warn',
  'Asked, not sent yet': 'warn',
  'Sent, waiting for an answer': 'warn',
  'With staff': 'warn',
};
export const txTone = (word: string): TxTone => TONES[word] ?? 'plain';
export const txTagClass = (word: string) => `ops-tag ops-${txTone(word)}`;

type StepOf = { kind: OpsTransactionKind; method?: string | null };
const PAID_BY: Record<string, string> = {
  card: 'Paid by card',
  bank_transfer: 'Paid by bank transfer',
  saved_card: 'Paid with their saved card',
  balance: 'Paid from the TipMe balance',
};

/** One step of what happened, in the words of what it happened to. */
export function stepWords(
  of: StepOf,
  what: OpsTransactionStep['what'],
): string {
  const withdrawal = of.kind === 'withdrawals';
  switch (what) {
    case 'started':
      return 'Started';
    case 'asked':
      return 'Asked';
    case 'paid':
      return withdrawal
        ? 'Paid to the bank'
        : (PAID_BY[of.method ?? ''] ?? 'Paid');
    case 'added':
      return 'Added to their money';
    case 'sent':
      return withdrawal ? 'Sent to the bank' : 'Sent to our payment partner';
    case 'failed':
      return withdrawal
        ? 'Failed. The money is back in their balance'
        : 'Failed';
    case 'returned':
      return 'Sent back by the bank';
    case 'refunded':
      return 'Refunded';
    case 'charged_back':
      return 'Money went back to the supporter';
    case 'expired':
      return 'Expired, never paid';
    case 'cancelled':
      return 'Cancelled';
  }
}

const SHORT = {
  day: 'numeric',
  month: 'short',
  timeZone: 'Africa/Lagos',
} as const;
const dayShort = new Intl.DateTimeFormat('en-GB', SHORT);
const dayLong = new Intl.DateTimeFormat('en-GB', { ...SHORT, year: 'numeric' });
const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Africa/Lagos',
});
const year = new Intl.DateTimeFormat('en-GB', {
  year: 'numeric',
  timeZone: 'Africa/Lagos',
});

/** "2 Jan, 09:42" in Lagos; the year too when it isn't this one. */
export function timeWords(iso: string, now: number): string {
  const at = new Date(iso);
  const day =
    year.format(at) === year.format(new Date(now))
      ? dayShort.format(at)
      : dayLong.format(at);
  return `${day}, ${clock.format(at)}`;
}
export const clockWords = (iso: string) => clock.format(new Date(iso));
/** "1 Feb 2027". */
export const dayWords = (iso: string) => dayLong.format(new Date(iso));
