import { withAmount } from '@/components/dashboard/collect-status';

/**
 * What a hidden amount shows in place of its digits (G2 #5, owner 18 Dec 2026: "the blur is very
 * light, almost useless"): a fixed stand-in, blurred, so the real figure is never in the page,
 * however light the blur, and its width says nothing about the amount.
 */
export const HIDDEN_DIGITS = '00,000';

/**
 * A hidden amount at the size of the text around it: "Amount hidden" for screen readers, and the
 * blurred stand-in (₦ and HIDDEN_DIGITS) for the eye. Inside an element with `dp-hidden`.
 */
export function HiddenAmount() {
  return (
    <>
      <span className="dp-sr">Amount hidden</span>
      <span className="dp-amt money" aria-hidden="true">
        ₦{HIDDEN_DIGITS}
      </span>
    </>
  );
}

/**
 * A line under the balance that names an amount (the ready line, the kept line): with Hide balance
 * on, its amount is the blurred stand-in and screen readers hear it is hidden, as the total's does
 * (fix round 1, M4; G2 #5). With no amount (`minor` null) it is `text` as it is.
 */
export function HideableAmountLine({
  testId,
  hidden,
  minor,
  text,
  sentence,
}: {
  testId: string;
  hidden: boolean;
  minor: string | null;
  text: string | null;
  sentence: (amount: string) => string;
}) {
  if (minor === null)
    return (
      <p className="dp-pend" data-testid={testId}>
        {text}
      </p>
    );
  if (!hidden)
    return (
      <p className="dp-pend" data-testid={testId}>
        {withAmount(sentence, minor)}
      </p>
    );
  const mark = '\u0000';
  const [before = '', after = ''] = sentence(mark).split(mark);
  return (
    <p className="dp-pend dp-hidden" data-testid={testId}>
      {before}
      <HiddenAmount />
      {after}
    </p>
  );
}
