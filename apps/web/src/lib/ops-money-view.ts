import type {
  OpsMoney,
  OpsMoneyCheck,
  OpsMoneyPartner,
  OpsTransactionRow,
} from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import {
  bankWords,
  clockWords,
  dayWords,
  proPlanWords,
  timeWords,
} from './ops-transactions-view.ts';

// One person's or business's money (board batch 54, approved 2 Jan 2027), in words. Pure, so each
// sentence can be tested against what was read. TipMe's own records come first; the payment partner's
// answer is `undefined` while it is being asked, null when they have no account there, and its
// `reading` is null when it didn't answer. Nothing is said about the partner that it didn't say.

type Partner = OpsMoneyPartner | null | undefined;
type Of<K extends OpsMoneyCheck['key']> = Extract<OpsMoneyCheck, { key: K }>;

const ZERO = BigInt(0);
const find = <K extends OpsMoneyCheck['key']>(money: OpsMoney, key: K) =>
  money.checks.find((check) => check.key === key) as Of<K> | undefined;
const business = (money: OpsMoney) => money.owner.kind === 'business';
const abs = (minor: string) => formatNaira(minor.replace('-', ''));
const notZero = (minor: string) => BigInt(minor) !== ZERO;

const CURRENCIES: Record<string, string> = {
  USD: 'US dollars',
  GBP: 'British pounds',
  EUR: 'euros',
};
const currencyWords = (code: string) =>
  CURRENCIES[code] ?? `another currency (${code})`;

const notNaira = (partner: Partner) => {
  const code = partner?.reading?.bankCurrency;
  return code && code !== 'NGN' ? code : null;
};
/** Their newest withdrawal was refused because the bank couldn't be put in naira. */
const refusedForNaira = (money: OpsMoney) => {
  const newest = money.latest.find((row) => row.kind === 'withdrawals');
  return newest?.kind === 'withdrawals' && newest.state === 'failed'
    ? newest.refusedCode === 'BANK_NOT_IN_NAIRA'
    : false;
};

export type CanWithdraw = 'yes' | 'no' | 'probably' | 'checking';

/** The answer at the top of the list, and never surer than what was read. */
export function canWithdraw(money: OpsMoney, partner: Partner): CanWithdraw {
  const lines = checkLines(money, partner, 0).map((line) => line.state);
  if (lines.includes('no')) return 'no';
  if (partner === undefined) return 'checking';
  return lines.includes('unknown') || partner?.reading === null
    ? 'probably'
    : 'yes';
}

const ANSWERS = { yes: ' Yes', no: ' No', probably: ' Probably', checking: '' };

/** The list's title, and when it was read: the partner's answer, or the records' with none to ask. */
export function canWords(
  money: OpsMoney,
  partner: Partner,
  readAt: string,
): { title: string; read: string } {
  return {
    title: `Can they withdraw?${ANSWERS[canWithdraw(money, partner)]}`,
    read:
      partner === undefined
        ? 'Checking…'
        : partner && !partner.reading
          ? 'Couldn’t check just now'
          : `Checked now, ${clockWords(partner?.checkedAt ?? readAt)}`,
  };
}

export interface CheckLine {
  key: string;
  title: string;
  says: string;
  state: 'yes' | 'no' | 'unknown' | 'asking';
}

export function checkLines(
  money: OpsMoney,
  partner: Partner,
  now: number,
): CheckLine[] {
  const lines: CheckLine[] = [];
  const add = (
    key: string,
    title: string,
    says: string,
    state: CheckLine['state'],
  ) => lines.push({ key, title, says, state });
  const yes = (ok: boolean) => (ok ? 'yes' : 'no');

  const ready = find(money, 'money');
  if (ready)
    add(
      'money',
      'They have money ready',
      moneySays(money, ready),
      yes(ready.ok),
    );

  if (find(money, 'account'))
    add(
      'account',
      'Their payment account is ready',
      'Our payment partner hasn’t finished setting it up',
      'no',
    );
  else if (partner?.reading && !partner.reading.paysOut)
    add(
      'account',
      'Their payment account is ready',
      'Our payment partner isn’t letting it pay out now',
      'no',
    );

  const bank = find(money, 'bank');
  if (bank)
    add('bank', 'A bank is saved', bankSays(money, bank, now), yes(bank.ok));
  if (money.bank && partner !== null)
    lines.push({
      key: 'naira',
      title: 'The bank takes naira',
      ...naira(money, partner),
    });

  const pin = find(money, 'pin');
  if (pin)
    add(
      'pin',
      business(money)
        ? 'An owner has a withdrawal PIN'
        : 'They have a withdrawal PIN',
      pinSays(pin, now),
      yes(pin.ok),
    );

  const hold = find(money, 'hold');
  if (hold)
    add(
      'hold',
      'Nobody stopped their withdrawals',
      holdSays(hold, now),
      yes(hold.ok),
    );

  const on = find(money, 'switch');
  if (on)
    add(
      'switch',
      'Withdrawals are on for everyone',
      on.ok ? 'The switch on Overview' : 'Staff switched them off for now',
      yes(on.ok),
    );
  return lines;
}

function moneySays(money: OpsMoney, check: Of<'money'>): string {
  switch (check.why) {
    case 'ready':
      return formatNaira(check.amountMinor);
    case 'never_tipped':
      return 'Nobody has tipped them yet';
    case 'nothing':
      return 'Nothing is left to withdraw';
    case 'arriving':
      return `${formatNaira(money.arrivingMinor)} is still arriving`;
    case 'needs_bank':
      return 'It waits until they add a bank';
    case 'below_zero':
      return `They are ${abs(check.amountMinor)} below zero`;
    case 'too_little':
      return `${formatNaira(check.amountMinor)}. The smallest withdrawal is ${formatNaira(check.minimumMinor)}`;
    case 'limit_today':
      return `${formatNaira(check.amountMinor)}, but today’s limit is used up`;
  }
}

function bankSays(money: OpsMoney, check: Of<'bank'>, now: number): string {
  const saved = money.bank ? bankWords(money.bank) : '';
  switch (check.why) {
    case 'saved':
      return saved;
    case 'none':
      return 'No bank yet';
    case 'being_checked':
      return `${saved}. It’s still being checked`;
    case 'refused':
      return `${saved}. It was turned down, so they need another`;
    case 'name_with_staff':
      return `${saved}. The name on it doesn’t match, and staff are deciding`;
    case 'name_changed':
      return `${saved}. The business’s name changed after it was saved`;
    case 'new_bank':
      return `${saved}. Changed lately, so withdrawals start ${check.until ? `on ${timeWords(check.until, now)}` : 'soon'}`;
  }
}

function pinSays(check: Of<'pin'>, now: number): string {
  switch (check.why) {
    case 'set':
      return 'Not locked';
    case 'none':
      return 'Not set yet';
    case 'locked':
      return 'Locked after too many wrong tries';
    case 'just_reset':
      return `Just reset, so withdrawals start ${check.until ? `on ${timeWords(check.until, now)}` : 'soon'}`;
  }
}

function holdSays(check: Of<'hold'>, now: number): string {
  const on = check.at ? ` on ${timeWords(check.at, now)}` : '';
  switch (check.why) {
    case 'none':
      return 'No hold on this account';
    case 'staff':
      return `Staff stopped them${on}.${check.issueId ? ' An issue is open' : ''}`.replace(
        /\.$/,
        '',
      );
    case 'money_back':
      return `Stopped${on} after money went back to a supporter`;
    case 'below_zero':
      return `Stopped${on} because their money went below zero`;
    case 'unexpected':
      return `Stopped${on} after a payout TipMe didn’t ask for`;
    case 'same_bank':
      return `Stopped${on} because another page uses the same bank account`;
    case 'suspended':
      return 'The business is paused';
  }
}

function naira(
  money: OpsMoney,
  partner: Exclude<Partner, null>,
): Pick<CheckLine, 'says' | 'state'> {
  if (partner === undefined)
    return { says: 'Checking with our payment partner', state: 'asking' };
  const code = partner.reading?.bankCurrency;
  if (!partner.reading)
    return { says: 'Our payment partner didn’t answer', state: 'unknown' };
  if (!code)
    return { says: 'Our payment partner didn’t say', state: 'unknown' };
  if (code === 'NGN')
    return {
      says:
        money.bank?.status === 'usable'
          ? 'Saved in naira and approved'
          : 'Saved in naira',
      state: 'yes',
    };
  // TipMe asks for the bank to be corrected before it sends a withdrawal, so only a refusal of that
  // makes another currency a "no".
  return refusedForNaira(money)
    ? {
        says: `Our payment partner has it in ${currencyWords(code)} and wouldn’t correct it, so nothing can be sent`,
        state: 'no',
      }
    : {
        says: `Our payment partner has it in ${currencyWords(code)}. TipMe asks them to correct it before sending`,
        state: 'unknown',
      };
}

/** The one thing staff can do about it, when there is one. */
export function whatToDo(money: OpsMoney, partner: Partner): string | null {
  if (!notNaira(partner) || !refusedForNaira(money)) return null;
  return money.owner.collection === 'direct'
    ? 'Ask them to save their bank again, or offer them a move to You collect.'
    : 'Ask them to save their bank again.';
}

const HOLD_SAYS: Record<Exclude<Of<'hold'>['why'], 'none'>, string> = {
  staff: 'Staff stopped their withdrawals.',
  money_back: 'Money went back to a supporter.',
  below_zero: 'Their money went below zero.',
  unexpected: 'A payout went out that TipMe didn’t ask for.',
  same_bank: 'Another page uses the same bank account.',
  suspended: 'The business is paused.',
};

/** What they can take out now, and a sentence. Stopped, it is nothing, whatever they have. */
export function moneyHead(
  money: OpsMoney,
  partner: Partner,
): { minor: string; say: string } {
  const minor = money.readyMinor;
  const hold = find(money, 'hold');
  const why = find(money, 'money')?.why;
  if (why === 'below_zero')
    return {
      minor,
      say: 'They are below zero after money went back to a supporter.',
    };
  if (hold && hold.why !== 'none')
    return {
      minor: '0',
      say: notZero(minor)
        ? `${formatNaira(minor)} is on hold. ${HOLD_SAYS[hold.why]}`
        : HOLD_SAYS[hold.why],
    };
  if (why === 'never_tipped')
    return { minor, say: 'Nobody has tipped them yet.' };
  if (why === 'needs_bank')
    return {
      minor,
      say: `${formatNaira(money.arrivingMinor)} is waiting for them to add a bank.`,
    };
  if (notNaira(partner) && refusedForNaira(money))
    return {
      minor,
      say: 'They can’t withdraw it: their bank isn’t saved in naira.',
    };
  const arriving = notZero(money.arrivingMinor);
  const held = notZero(money.onHoldMinor);
  const onHold = `${formatNaira(money.onHoldMinor)} is on hold for a refund or a dispute.`;
  if (arriving)
    return {
      minor,
      say: `${formatNaira(money.arrivingMinor)} more is arriving. ${held ? onHold : 'Nothing is on hold.'}`,
    };
  return { minor, say: held ? onHold : 'Nothing is arriving or on hold.' };
}

/** Where their money went: what came in, what left it (with a minus), and what is theirs now. */
export function sumLines(
  money: OpsMoney,
): { title: string; minor: string; total?: true }[] {
  const { sums } = money;
  const biz = business(money);
  const out = (title: string, minor: string, always = false) =>
    always || notZero(minor) ? [{ title, minor: String(-BigInt(minor)) }] : [];
  return [
    {
      title: biz ? 'Its share of tips' : 'Tips paid to them',
      minor: sums.inMinor,
    },
    ...out('TipMe’s fees', sums.feesMinor, !biz),
    ...out('Shared with a business', sums.sharedMinor),
    ...out('Given back to supporters', sums.givenBackMinor),
    ...out('Withdrawn', sums.withdrawnMinor, true),
    ...out('On its way to the bank', sums.sendingMinor),
    ...out('Withdrawal fees', sums.withdrawalFeesMinor),
    ...out(`Pro, paid from ${biz ? 'its' : 'their'} money`, sums.proMinor),
    ...(notZero(sums.otherMinor)
      ? [{ title: 'Anything else', minor: sums.otherMinor }]
      : []),
    {
      title: biz ? 'Its money now' : 'Their money now',
      minor: sums.nowMinor,
      total: true as const,
    },
  ];
}

/** The payment partner's figure beside TipMe's. Null when there is nothing there to compare. */
export function matchWords(
  money: OpsMoney,
  partner: Partner,
): {
  minor: string | null;
  tag: 'Matches' | 'Doesn’t match' | null;
  says: string;
} | null {
  if (partner === null) return null;
  if (partner === undefined)
    return { minor: null, tag: null, says: 'Checking…' };
  const { reading } = partner;
  if (!reading)
    return {
      minor: null,
      tag: null,
      says: 'They didn’t answer. TipMe’s own figures above are complete.',
    };
  const minor = reading.amountMinor;
  if (reading.gapMinor === null || reading.matches === null)
    return {
      minor,
      tag: null,
      says: 'Their money is with more than one partner, so this can’t be compared.',
    };
  const gap = abs(reading.gapMinor);
  if (!reading.matches)
    return {
      minor,
      tag: 'Doesn’t match',
      says: reading.gapMinor.startsWith('-')
        ? `They have ${gap} more than TipMe shows. Nothing was changed.`
        : `TipMe shows ${gap} more than they do. Nothing was changed.`,
    };
  return {
    minor,
    tag: 'Matches',
    says: notZero(reading.gapMinor)
      ? `Within ${gap} of what TipMe shows`
      : notZero(reading.promisedMinor)
        ? `${formatNaira(reading.promisedMinor)} of it is already on its way out`
        : notZero(money.arrivingMinor)
          ? business(money)
            ? `The ${formatNaira(money.arrivingMinor)} arriving hasn’t reached it yet`
            : `The ${formatNaira(money.arrivingMinor)} arriving is still with TipMe`
          : 'The same amount TipMe shows',
  };
}

/** The notice over the page; null unless both figures were read and differ. */
export function mismatchWords(partner: Partner): string | null {
  const reading = partner?.reading;
  if (!reading?.gapMinor || reading.matches !== false) return null;
  const gap = abs(reading.gapMinor);
  return reading.gapMinor.startsWith('-')
    ? `Our payment partner has ${gap} more than TipMe shows.`
    : `TipMe shows ${gap} more than our payment partner.`;
}

const COUNTRY = new Intl.DisplayNames(['en'], { type: 'region' });
const BANK_TAGS = {
  usable: 'Approved',
  pending_review: 'Being checked',
  rejected: 'Turned down',
} as const;

/** The Payment setup card: what was saved, and what the partner says of it once it has answered. */
export function accountLines(
  money: OpsMoney,
  partner: Partner,
): { title: string; says: string; tag: string | null }[] {
  const { owner, account, bank } = money;
  const reading = partner?.reading;
  const where = reading?.country ? COUNTRY.of(reading.country) : null;
  const pays = reading
    ? reading.paysOut
      ? 'Can pay out'
      : 'Can’t pay out now'
    : 'Opened';
  return [
    ...(owner.collection
      ? [
          {
            title: 'Collection',
            says:
              owner.collection === 'collect'
                ? 'You collect'
                : 'Account collects',
            tag: null,
          },
        ]
      : []),
    {
      title: 'Payment account',
      says: account ? (where ? `${where}. ${pays}` : pays) : 'Not opened yet',
      tag: account ? (account.ready ? 'Ready' : 'Being set up') : null,
    },
    {
      title: 'Bank',
      says: bank
        ? `${bankWords(bank)}, saved ${dayWords(bank.savedAt)}`
        : 'None saved',
      tag: bank ? BANK_TAGS[bank.status] : null,
    },
    ...(bank ? [{ title: 'Name on the bank', ...nameLine(money, bank) }] : []),
  ];
}

function nameLine(
  money: OpsMoney,
  bank: NonNullable<OpsMoney['bank']>,
): { says: string; tag: string | null } {
  switch (bank.nameCheck) {
    case 'matched':
      return {
        says: business(money)
          ? 'The same as the business’s name'
          : 'The same as their legal name',
        tag: 'Matched',
      };
    case 'approved':
      return { says: 'Different, and staff allowed it', tag: 'Approved' };
    case 'review':
      return { says: 'Different, and staff are deciding', tag: 'With staff' };
    case null:
      return {
        says:
          money.owner.collection === 'direct'
            ? 'Only checked for You collect'
            : 'Not checked',
        tag: null,
      };
  }
}

const BY: Record<string, string> = {
  card: 'by card',
  bank_transfer: 'by bank transfer',
  saved_card: 'with a saved card',
  balance: 'from the TipMe balance',
};
const minus = (minor: string) => `-${minor}`;

/** One of their latest: what it was, and its amount, with a minus for money that left. */
export function latestWords(row: OpsTransactionRow): [string, string] {
  switch (row.kind) {
    case 'tips':
      return [row.method ? `Tip ${BY[row.method]}` : 'Tip', row.amountMinor];
    case 'withdrawals':
      return [
        row.bank ? `Withdrawal to ${bankWords(row.bank)}` : 'Withdrawal',
        minus(row.amountMinor),
      ];
    case 'refunds':
      // A Pro month given back goes to them; a tip given back leaves them.
      return row.what === 'tip'
        ? ['Refund of a tip', minus(row.amountMinor)]
        : ['Refund of a Pro month', row.amountMinor];
    case 'pro':
      return [
        `${proPlanWords(row)}, ${BY[row.method]}`,
        minus(row.amountMinor),
      ];
  }
}
