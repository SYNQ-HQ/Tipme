// Ops → Developers → App fees in the board's words (public API step 9, boards F8–F10). No React, so
// node tests read it. No cap number lives here: "Not set." until staff store one through F8.
import {
  koboWords,
  percentToBps,
  type AppFeeProcessingPayer,
  type OpsAppEarnings,
} from '@tipme/contracts';

export const CAP_WORDS = {
  cap: 'Use a percent above 0 and at most 100, up to two decimals.',
  payer: 'Choose who pays processing.',
  why: 'Say why, in at least 10 characters. The second person and the audit log read it.',
} as const;

export interface CapForm {
  cap: string;
  payer: AppFeeProcessingPayer | null;
  why: string;
}

/** F8 'err': what is wrong with the cap form, field by field; empty when it can go. */
export function capFormProblems(
  form: CapForm,
): Partial<Record<keyof CapForm, string>> {
  const out: Partial<Record<keyof CapForm, string>> = {};
  if (percentToBps(form.cap.trim()) === null) out.cap = CAP_WORDS.cap;
  if (!form.payer) out.payer = CAP_WORDS.payer;
  if (form.why.trim().length < 10) out.why = CAP_WORDS.why;
  return out;
}

/** F8's giant word: "Not set." with no number, or "Set.". */
export function capWord(current: { capBps: number } | null): string {
  return current ? 'Set.' : 'Not set.';
}

const PAYER: Record<AppFeeProcessingPayer, string> = {
  app: 'The app: taken from its fee',
  tipme: 'TipMe: from its own fee',
};

export function payerWords(payer: AppFeeProcessingPayer): string {
  return PAYER[payer];
}

/** F9: a custom TipMe rate from 2% to 10% (the plan-fee bounds); null when it is fine. */
export function rateProblem(text: string): string | null {
  const bps = percentToBps(text.trim());
  if (bps === null) return 'Use a percent from 2% to 10%, up to two decimals.';
  if (bps < 200)
    return 'Never below 2%. That’s the floor for every TipMe rate.';
  if (bps > 1000) return 'At most 10%, the top of the plan-fee bounds.';
  return null;
}

type Line = NonNullable<OpsAppEarnings['lines']>[number];

/** F10: one app_payable line as the board writes it: what, the signed amount, red when taken back. */
export function ledgerLineWords(line: Line): {
  what: string;
  amount: string;
  bad: boolean;
} {
  const naira = koboWords(line.amountMinor);
  const amount =
    line.amountMinor === '0'
      ? naira
      : `${line.direction === 'credit' ? '+' : '−'}${naira}`;
  const tip = line.tip ?? 'a tip';
  const payout = line.payout ?? 'a withdrawal';
  switch (line.kind) {
    case 'fee':
      return { what: `Fee from ${tip}`, amount, bad: false };
    case 'refund_kept':
      return {
        what: `Refund of ${tip} by staff: app fee kept`,
        amount,
        bad: false,
      };
    case 'chargeback':
      return { what: `Chargeback on ${tip}`, amount, bad: true };
    case 'dispute':
      return { what: `Dispute lost on ${tip}`, amount, bad: true };
    case 'withdrawal':
      return {
        what: `Withdrawal ${payout} to the owner’s bank`,
        amount,
        bad: false,
      };
    case 'withdrawal_returned':
      return { what: `Withdrawal ${payout} came back`, amount, bad: false };
  }
}

/** F10 Totals: withdrawn so far, less any that came back, in kobo. */
export function withdrawnMinor(lines: readonly Line[]): string {
  let total = BigInt(0);
  for (const line of lines) {
    if (line.kind === 'withdrawal') total += BigInt(line.amountMinor);
    if (line.kind === 'withdrawal_returned') total -= BigInt(line.amountMinor);
  }
  return total.toString();
}
