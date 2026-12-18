import type {
  AccountResetRefusal,
  OpsAccountResetCancelRequest,
  OpsAccountResetCard,
} from '@tipme/contracts';
import {
  outcomeIsUnknown,
  readFailure,
  refusalWords,
  type ReadFailure,
} from './ops-answers.ts';
import { when } from './ops-when.ts';

/** The brief's words use the straight apostrophe; shared ops words use the curly one. One style here. */
const straight = (text: string) => text.replace(/\u2019/g, "'");

/*
 * Account reset words (spec 2026-11-27 §5.8, §7). Refusals always show as words, never codes. The
 * partner is "our payment partner"; nothing here says TipMe is licensed or approved.
 */

/** Why a reset can't start or be confirmed, for staff on the ops Reset card. */
export const OPS_RESET_REFUSAL_WORDS: Record<AccountResetRefusal, string> = {
  HAS_BALANCE: 'They still have money with us',
  PAYOUT_IN_PROGRESS: 'A withdrawal is on its way',
  PAYMENT_IN_PROGRESS: 'A tip to them is still being paid',
  SHARE_IN_PROGRESS: 'A business share is still moving',
  PRO_PAYMENT_IN_PROGRESS: "A Pro payment isn't settled yet",
  BANK_CHANGE_IN_PROGRESS: "They're changing their bank account right now",
  WITHDRAWAL_HOLD: 'Their withdrawals are on hold',
  PAYMENT_SETUP_IN_PROGRESS:
    'Their payment setup is stuck mid-way. Resolve it first (payment repair), then start the reset again',
  RECOVERY_OPEN: 'An account recovery is open',
  PAGE_SUSPENDED: 'The page is paused. Unpause it first',
  EMAIL_VERIFICATION_REQUIRED: 'They have no verified email',
  CANNOT_RESET_SELF: "You can't reset your own page",
  PROFILE_NOT_FOUND: "There's no page to reset",
  INVALID_INPUT: 'This is a release-check page',
  FORBIDDEN: 'The person who sent the link no longer can. Send a new link',
};

/** Anything the person can't fix by waiting: support helps, and says no more than that. */
const ASK_SUPPORT =
  "We can't reset your page right now. Reply to our email and our support team will help.";

/** Why a confirm was refused, for the person on the confirm page: what to do next. */
export const PERSON_RESET_REFUSAL_WORDS: Record<AccountResetRefusal, string> = {
  HAS_BALANCE: "Withdraw what's in your balance, then open this link again.",
  PAYOUT_IN_PROGRESS:
    'Wait for your withdrawal to arrive, then open this link again.',
  PAYMENT_IN_PROGRESS:
    'A tip to you is still being paid. Open this link again in a few minutes.',
  SHARE_IN_PROGRESS:
    'Some money is still moving on your account. Open this link again in a little while.',
  PRO_PAYMENT_IN_PROGRESS:
    "Your Pro payment isn't settled yet. Open this link again once it is.",
  BANK_CHANGE_IN_PROGRESS:
    "You're changing your bank account. Finish that, then open this link again.",
  WITHDRAWAL_HOLD: ASK_SUPPORT,
  PAYMENT_SETUP_IN_PROGRESS: ASK_SUPPORT,
  RECOVERY_OPEN: ASK_SUPPORT,
  PAGE_SUSPENDED: ASK_SUPPORT,
  EMAIL_VERIFICATION_REQUIRED: ASK_SUPPORT,
  CANNOT_RESET_SELF: ASK_SUPPORT,
  PROFILE_NOT_FOUND: ASK_SUPPORT,
  INVALID_INPUT: ASK_SUPPORT,
  FORBIDDEN: ASK_SUPPORT,
};

/** What a reset clears, short, as the confirm email lists it (§3.2, §8.1). */
export const RESET_CLEARS: readonly string[] = [
  'Their name, bio, photo and cover',
  'Their links',
  'Their page style and designs',
  'Their tip amounts and thank-you message',
  'Their campaigns, monthly recaps and the supporters who chose to be recognised',
];

/** What a reset keeps, short, as the confirm email lists it (§3.1, §8.1). */
export const RESET_KEEPS: readonly string[] = [
  'Their sign-in and email',
  'Their username (they can change it once for free while they set up)',
  'Their Pro and business roles',
  'All their tips, withdrawals and statements',
];

/** Whether this person's payment setup goes with the reset (§4). */
export const resetPaymentLine = (paymentSetup: 'clear' | 'keep') =>
  paymentSetup === 'keep'
    ? 'Their payment setup has received money, so it stays; they change their bank account the normal way'
    : "Their payment setup was never used, so it's cleared too";

/** The open link, as staff read it (§5.8); null when no link is open. */
export function pendingLine(card: OpsAccountResetCard): string | null {
  const open = card.open;
  if (!open) return null;
  return `Reset link sent to ${open.maskedEmail} by ${open.requestedBy} at ${when(open.createdAt)}, expires ${when(open.expiresAt)}`;
}

/**
 * Cancelling names the reset the card showed (ruling T14-a), so a newer link someone else sent
 * meanwhile is never cancelled by mistake.
 */
export function cancelRequest(
  profileId: string,
  open: NonNullable<OpsAccountResetCard['open']>,
  reason: string,
): { path: string; body: OpsAccountResetCancelRequest } {
  return {
    path: `/v1/ops/pages/${profileId}/reset/cancel`,
    body: { reason, resetId: open.resetId },
  };
}

/**
 * Every cancel failure, whatever its code: the link was already used, cancelled, replaced or ran out,
 * or the cancel didn't go through. The card reads itself again to show where it stands.
 */
export const CANCEL_FAILED_WORDS =
  "That link is no longer open, or the cancel didn't go through. The card now shows where the reset stands.";

/**
 * The cancel failure's title. "Not cancelled" only when the server definitely refused: with no
 * answer, a timeout or a 5xx the cancel may have gone through, so the title claims nothing.
 */
export function cancelFailedTitle(answer: {
  status: number;
  code: string;
}): string {
  return outcomeIsUnknown(answer) ? 'Check where it stands' : 'Not cancelled';
}

/** The refusal a confirm recorded, in words; a code this screen doesn't know yet stays plain. */
export function lastRefusalWords(code: string): string {
  return (
    OPS_RESET_REFUSAL_WORDS[code as AccountResetRefusal] ??
    "Their last try was refused for a reason this screen can't show yet"
  );
}

const STAFF_REFUSALS = new Set<string>(
  Object.keys(OPS_RESET_REFUSAL_WORDS).filter(
    // FORBIDDEN on a start is the staff member's own role, answered neutrally below; the sentence
    // above is only for a link whose sender lost access.
    (code) => code !== 'FORBIDDEN',
  ),
);

/** Why "Send reset link" didn't start one, in words. */
export function startRefusalWords(answer: {
  status: number;
  code: string;
  message?: string;
}): string {
  if (STAFF_REFUSALS.has(answer.code))
    return OPS_RESET_REFUSAL_WORDS[answer.code as AccountResetRefusal];
  // A release-check page is INVALID_INPUT, which the API answers as 400 VALIDATION_FAILED. The reason
  // box already holds the reason to 10–500 characters, so nothing else sends that answer.
  if (answer.code === 'VALIDATION_FAILED')
    return OPS_RESET_REFUSAL_WORDS.INVALID_INPUT;
  // The fallback never shows a server message: it could carry a code.
  return straight(refusalWords({ status: answer.status, code: answer.code }));
}

/** Why the card didn't load, as the other admin screens say it, in this card's apostrophe. */
export function resetReadFailure(answer: {
  status: number;
  code: string;
}): ReadFailure {
  // Never the server's message: it could carry a code.
  const failure = readFailure(
    { status: answer.status, code: answer.code },
    'resetting pages',
  );
  return { ...failure, words: straight(failure.words) };
}
