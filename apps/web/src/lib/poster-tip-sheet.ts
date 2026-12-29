// The poster Tips' tip sheet as pure functions (plan 2026-12-13-dashboard-tips-fidelity, Task 7).
// Relative imports only: node --test reads this file.
import type { MyTipDetail, TipState } from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import { noteWhen } from './poster-home.ts';
import { purposeLabels } from './tip-purpose.ts';

export interface TipStep {
  label: string;
  small: string;
  /** Done (purple tick); off steps are grey. */
  on: boolean;
  /** A declined or expired tip's last step (red). */
  bad?: boolean;
}

/**
 * The reference's three steps (tipSheet 1469–1472). The first step's `small` is the tip's "when",
 * which the sheet fills in. A declined or expired tip has no third step: it never reached a balance.
 * A paid one has none: it already reads as paid (owner, 28 Dec 2026).
 */
export function tipSteps(state: TipState): TipStep[] {
  const sent: TipStep = { label: 'Tip sent', small: '', on: true };
  if (state === 'failed')
    return [sent, { label: 'Declined', small: '', on: false, bad: true }];
  if (state === 'cancelled')
    return [sent, { label: 'Expired', small: '', on: false, bad: true }];
  if (state === 'confirming')
    return [
      sent,
      { label: 'Being checked', small: 'Usually a few minutes', on: false },
      { label: 'In your balance', small: 'Once it clears', on: false },
    ];
  return [];
}

export interface FeeLine {
  label: string;
  minor: string;
}

export interface SheetRow {
  label: string;
  /** The row as text. Amount rows also carry `minor`, which the sheet draws in the money face. */
  value: string;
  minor?: string;
  /** Drawn with a minus sign before the amount. */
  minus?: boolean;
}

/**
 * The sheet's key/value rows (reference .kv 278–281): what is kept, the fee line (today's feeLine,
 * flag F9), when, where the tip came from (flag F6), and today's For and Reference rows when set.
 */
export function sheetRows(
  tip: Pick<MyTipDetail, 'at' | 'netMinor' | 'campaignName' | 'purpose'> & {
    /** Older APIs send none. */
    linkTag?: string | null;
    /** Public API step 9 (F7); older APIs send none. */
    app?: MyTipDetail['app'];
    supporterLabel?: string | null;
    /** Older APIs, and naira tips, send none. */
    fromAbroad?: true;
    proof: Pick<MyTipDetail['proof'], 'referenceTail'>;
  },
  fee: FeeLine,
  now: Date = new Date(),
): SheetRow[] {
  const rows: SheetRow[] = [
    // F7: a refunded or taken-back tip through an app keeps nothing.
    tip.app?.reversal
      ? { label: 'You keep', value: formatNaira(0), minor: '0' }
      : {
          label: 'You keep',
          value: formatNaira(tip.netMinor),
          minor: tip.netMinor,
        },
    // Today's fee row shows what came off with a minus sign.
    {
      label: fee.label,
      value: `−${formatNaira(fee.minor)}`,
      minor: fee.minor,
      minus: true,
    },
    { label: 'When', value: noteWhen(tip.at, now) },
  ];
  // Public API step 9 (F7): a tip through an app says so, and that the app's fee was paid on top.
  if (tip.app) {
    rows.push({
      label: 'Came through',
      value: `${tip.app.name} (an app you connected)`,
    });
    rows.push({
      label: `${tip.app.name}’s fee`,
      value:
        BigInt(tip.app.feeMinor) > BigInt(0)
          ? `${formatNaira(tip.app.feeMinor)}, paid by ${tip.supporterLabel ?? 'the supporter'} on top. Not from your tip.`
          : 'None on your tips',
    });
  } else
    rows.push({
      label: 'Came from',
      value: `${tip.campaignName ?? 'Your page'}${tip.fromAbroad ? ', abroad' : ''}`,
    });
  // The tip link's source tag (public API step 7): the owner's own, never a supporter's.
  if (tip.linkTag) rows.push({ label: 'From link', value: tip.linkTag });
  if (tip.purpose)
    rows.push({ label: 'For', value: purposeLabels[tip.purpose] });
  if (tip.proof.referenceTail)
    rows.push({ label: 'Reference', value: `…${tip.proof.referenceTail}` });
  return rows;
}

const dayMonth = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
  });

/**
 * Board F7: a tip through an app that was refunded or taken back by the supporter's bank: the tag
 * and the slip under the rows, saying where each part went. Null for any other tip.
 */
export function appReversalSlip(
  tip: Pick<MyTipDetail, 'netMinor'> & {
    app?: MyTipDetail['app'];
    supporterLabel?: string | null;
  },
  fee: FeeLine,
): { tag: string; tone: 'done' | 'error'; title: string; say: string } | null {
  const reversal = tip.app?.reversal;
  if (!tip.app || !reversal) return null;
  const who = tip.supporterLabel ?? 'the supporter';
  const app = tip.app.name;
  if (reversal.kind === 'refund')
    return {
      tag: 'Refunded',
      tone: 'done',
      title: `TipMe refunded ${who} ${formatNaira(reversal.amountMinor)} on ${dayMonth(reversal.at)}`,
      say: `Your ${formatNaira(reversal.amountMinor)} went back to ${who}. TipMe kept its ${formatNaira(fee.minor)} fee and ${app} kept its ${formatNaira(tip.app.feeMinor)}, as with every refund.`,
    };
  const whose = who === 'the supporter' ? 'The supporter’s' : `${who}’s`;
  return {
    tag: 'Taken back',
    tone: 'error',
    title: `${whose} bank took the payment back`,
    say: `The bank took back the whole ${formatNaira(reversal.amountMinor)}. Your ${formatNaira(tip.netMinor)} came out of your balance; ${app}’s ${formatNaira(tip.app.feeMinor)} came out of its own earnings, not yours.`,
  };
}
