import type { OpsDollarTipsChangeRequest } from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import { dollarsToCents, formatDollars } from './dollars.ts';
import { bpsToPercent, percentToBps } from './fee-percent.ts';

/*
 * Ops → Dollar tips (ADR-0018): what a dollar card costs, the smallest tip and what is taken off the
 * rate. Staff only. Nobody types a rate: it is read from the payment partner. No React, so the rules
 * can be tested alone; the API checks everything again.
 */

export type DollarTipSettings = Omit<OpsDollarTipsChangeRequest, 'reason'>;

/** The contract's limits: a card cost of at most 30%, at most 5% off the rate, 8 digits of cents. */
const CARD_MAX_BPS = 3000;
const CUSHION_MAX_BPS = 500;
const CENTS = /^\d{1,8}$/;

/** "Card cost 7.5% + $0.43, smallest tip $5, 1.5% off the rate". */
export const dollarTipsSummary = (s: DollarTipSettings): string =>
  `Card cost ${bpsToPercent(s.cardRateBps)} + ${formatDollars(s.cardFixedMinor)}, smallest tip ${formatDollars(s.minMinor)}, ${bpsToPercent(s.cushionBps)} off the rate`;

/** "₦1,485.50 for $1", from kobo for one dollar. */
export const rateSentence = (rateMinor: string): string =>
  `${formatNaira(rateMinor)} for $1`;

const percent = (raw: string, max: number): number | null => {
  const bps = percentToBps(raw);
  return bps !== null && bps <= max ? bps : null;
};
const dollars = (raw: string): string | null => {
  const cents = dollarsToCents(raw);
  return cents !== null && CENTS.test(cents) ? cents : null;
};

export type DollarTipsFormAnswer =
  { ok: true; body: OpsDollarTipsChangeRequest } | { ok: false; error: string };

/**
 * The form's fields checked before asking: each figure, a change from the settings in use, and a
 * reason. `rateUsed` false: the last rate had jumped, and storing the same settings again is how
 * staff accept it, so then they need not differ.
 */
export function dollarTipsForm(
  input: Record<'rate' | 'fixed' | 'min' | 'cushion' | 'reason', string>,
  current: DollarTipSettings | null,
  rateUsed: boolean,
): DollarTipsFormAnswer {
  const no = (error: string) => ({ ok: false, error }) as const;
  const cardRateBps = percent(input.rate, CARD_MAX_BPS);
  if (cardRateBps === null)
    return no(
      'Write the card cost as a percentage from 0 to 30, for example 7.5.',
    );
  const cardFixedMinor = dollars(input.fixed);
  if (cardFixedMinor === null)
    return no('Write the fixed part in dollars, for example 0.43.');
  const minMinor = dollars(input.min);
  if (minMinor === null || minMinor === '0')
    return no('Write the smallest tip in dollars, for example 5.');
  const cushionBps = percent(input.cushion, CUSHION_MAX_BPS);
  if (cushionBps === null)
    return no(
      'Write what is taken off the rate as a percentage from 0 to 5, for example 1.5.',
    );
  if (
    rateUsed &&
    current?.cardRateBps === cardRateBps &&
    current.cardFixedMinor === cardFixedMinor &&
    current.minMinor === minMinor &&
    current.cushionBps === cushionBps
  )
    return no('Choose settings different from the ones in use now.');
  const reason = input.reason.trim();
  if (reason.length < 10)
    return no('Please write a reason of at least 10 characters.');
  return {
    ok: true,
    body: { cardRateBps, cardFixedMinor, minMinor, cushionBps, reason },
  };
}
