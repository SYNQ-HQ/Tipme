import type {
  OpsTipDetail,
  OpsTransactionDetail,
  OpsTransactionParty,
  OpsTransactionRow,
  OpsWithdrawalState,
} from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import { payoutAnswerReason, payoutAnswerWords } from './ops-payout-answer.ts';
import {
  bankWords,
  dayWords,
  methodWords,
  proPlanWords,
  REFUND_WORDS,
  rowWords,
  timeWords,
} from './ops-transactions-view.ts';

// One transaction's sheet (board batch 54), as rows of plain words and amounts: pure, so what staff
// read can be tested against what the server sent.

export interface SheetRow {
  label: string;
  says?: string;
  minor?: string;
  /** A state, drawn as its tag. */
  tag?: string;
  /** A reference, in the code face. */
  code?: string;
}

const PARTY: Record<OpsTransactionParty['kind'], string> = {
  person: '',
  business: ', a business',
  organisation: ', an organisation',
  app: ', an app',
};
const partyWords = (party: OpsTransactionParty) =>
  party.handle
    ? `${party.name}, @${party.handle}`
    : `${party.name}${PARTY[party.kind]}`;

const percent = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

/** The fee as a share of this tip, from the two amounts: never a figure written here. */
function feeWords(tip: OpsTipDetail): string {
  if (BigInt(tip.feeMinor) === BigInt(0)) return 'No fee on this tip';
  const share = `${percent.format((Number(tip.feeMinor) * 100) / Number(tip.amountMinor))}%`;
  if (tip.fromAbroad || !tip.method) return share;
  return `${share}, ${tip.method === 'card' ? 'card' : 'transfer'} cost included`;
}

function getWords(tip: OpsTipDetail, now: number): string | null {
  switch (tip.state) {
    case 'failed':
    case 'cancelled':
      return null;
    case 'unpaid':
      return 'If it’s paid';
    case 'checking':
      return 'Once it’s confirmed';
    case 'paid':
      if (!tip.arriving) return 'In their money';
      if (tip.arriving.needsBank) return 'Waiting for them to add a bank';
      return tip.arriving.readyAt
        ? `Arriving, ready by ${timeWords(tip.arriving.readyAt, now)}`
        : 'Arriving';
  }
}

const WHERE: Record<OpsWithdrawalState, string> = {
  waiting: 'Set aside for this withdrawal',
  sending: 'On its way to the bank',
  paid: 'In their bank',
  failed: 'Back in their balance',
  returned: 'Sent back by their bank',
};

/** Still going, so the partner's reference may yet come. */
const OPEN: ReadonlySet<OpsTransactionDetail['state']> = new Set([
  'checking',
  'unpaid',
  'waiting',
  'sending',
  'asked',
  'unsure',
]);

/** Why a withdrawal failed, for the list: words alone, or the code when nobody explained it. */
export const failedWords = (row: OpsTransactionRow): string | null =>
  row.kind === 'withdrawals' && row.state === 'failed'
    ? payoutAnswerReason(row.refusedCode)
    : null;

export function sheetRows(
  detail: OpsTransactionDetail,
  now: number,
): SheetRow[] {
  const status: SheetRow = { label: 'Status', tag: rowWords(detail).status };
  const reference: SheetRow = detail.referenceTail
    ? { label: 'Reference', code: `…${detail.referenceTail}` }
    : {
        label: 'Reference',
        says: OPEN.has(detail.state) ? 'None yet' : 'None',
      };
  const amount: SheetRow = { label: 'Amount', minor: detail.amountMinor };
  const party = partyWords(detail.party);
  switch (detail.kind) {
    case 'tips': {
      const gets = getWords(detail, now);
      const share = detail.businessShare;
      return [
        amount,
        { label: 'To', says: party },
        status,
        ...(detail.method
          ? [
              {
                label: 'Paid with',
                says: `${methodWords(detail.method)}${detail.fromAbroad ? ', in dollars from abroad' : ''}`,
              },
            ]
          : []),
        {
          label: 'TipMe’s fee',
          says: feeWords(detail),
          minor: detail.feeMinor,
        },
        ...(BigInt(detail.appFeeMinor) === BigInt(0)
          ? []
          : [{ label: 'The app’s fee', minor: detail.appFeeMinor }]),
        ...(share
          ? [{ label: `${share.name}’s share`, minor: share.amountMinor }]
          : []),
        ...(gets
          ? [
              {
                label: 'They get',
                says: gets,
                minor: String(
                  BigInt(detail.netMinor) - BigInt(share?.amountMinor ?? '0'),
                ),
              },
            ]
          : []),
        {
          label: 'Collection',
          says:
            detail.collection === 'collect'
              ? 'You collect'
              : 'Account collects',
        },
        reference,
      ];
    }
    case 'withdrawals': {
      return [
        amount,
        { label: 'For', says: party },
        status,
        ...(detail.state === 'failed'
          ? [
              {
                label: 'Why',
                says:
                  payoutAnswerWords(detail.refusedCode) ??
                  'Our payment partner gave no reason',
              },
            ]
          : []),
        { label: 'Where the money is', says: WHERE[detail.state] },
        {
          label: 'Bank',
          says: detail.bank ? bankWords(detail.bank) : 'Not recorded',
        },
        {
          label: 'Withdrawal fee',
          says:
            detail.feePaidBy === 'tipme'
              ? 'TipMe paid it'
              : detail.state === 'failed'
                ? 'Given back too'
                : 'On top of the amount',
          minor: detail.feeMinor,
        },
        reference,
      ];
    }
    case 'refunds':
      return [
        { label: 'Goes back', minor: detail.amountMinor },
        {
          label: 'What',
          says: `A ${formatNaira(detail.ofAmountMinor)} ${detail.what === 'tip' ? 'tip to' : 'Pro month for'} ${party}`,
        },
        ...(BigInt(detail.keptMinor) === BigInt(0)
          ? []
          : [
              {
                label: 'TipMe keeps',
                says: 'Its fee on the tip',
                minor: detail.keptMinor,
              },
            ]),
        status,
        { label: 'Reason', says: detail.reason || 'None written' },
        { label: 'Asked by', says: detail.askedBy ?? 'Not recorded' },
        {
          label: 'Approved by',
          says: detail.approvedBy
            ? `${detail.approvedBy}${detail.approvedAt ? `, ${timeWords(detail.approvedAt, now)}` : ''}`
            : 'No second person',
        },
        reference,
      ];
    case 'pro':
      return [
        amount,
        { label: 'Who', says: party },
        { label: 'Plan', says: proPlanWords(detail) },
        status,
        {
          label: 'Paid with',
          says:
            detail.method === 'saved_card'
              ? 'Saved card (auto-renew)'
              : methodWords(detail.method),
        },
        {
          label: 'Month',
          says:
            detail.startsAt && detail.endsAt
              ? `${dayWords(detail.startsAt)} to ${dayWords(detail.endsAt)}`
              : 'None: it wasn’t paid',
        },
        {
          label: 'Refund',
          says: detail.refund ? REFUND_WORDS[detail.refund] : 'None',
        },
        reference,
      ];
  }
}
