import { codeRequestRefusal } from '../email-code-words.ts';
import { whenAt } from '../redesign-withdraw.ts';

// Inviting an owner needs a code emailed to the owner who invites (25 Dec 2026). These words are the
// same on today's Business and the redesigned one.

export const OWNER_CAN = 'An owner can change the bank and withdraw.';
export const OWNER_CODE_FIRST =
  'We’ll email you a code first, to be sure it’s you.';
export const OWNER_CANCELLED =
  'We cancelled these when owners began to need a code. Send them again to invite them.';

/** Where the code went and what it does. `who`: an address or a name; null for a link. */
export const ownerCodeSentWords = (to: string, who: string | null) =>
  who === null
    ? `We’ve sent a code to ${to}. Enter it to make a link that invites an owner.`
    : `We’ve sent a code to ${to}. Enter it to invite ${who} as an owner.`;

/** A code that wasn't sent or wasn't taken; null leaves it to the invite form's own words. */
export function ownerCodeProblem(result: {
  code: string;
  retryAfterSeconds?: number;
  availableFrom?: string;
}): string | null {
  const limited = codeRequestRefusal(result);
  if (limited) return limited;
  switch (result.code) {
    case 'CODE_INVALID':
      return 'That code isn’t right or has expired. Check it, or ask for a new one.';
    case 'CODE_EXPIRED':
      return 'That code has expired. Ask for a new one.';
    case 'OWNER_INVITE_HELD':
      return result.availableFrom
        ? `You changed your sign-in email recently, so you can’t invite an owner until ${whenAt(result.availableFrom)}.`
        : 'You changed your sign-in email recently, so you can’t invite an owner yet.';
    case 'OWNER_INVITE_OPEN':
      return `They already have an open invitation to be an owner${
        result.availableFrom ? `, until ${whenAt(result.availableFrom)}` : ''
      }. To send a new one, cancel that one first.`;
    // A first address counts as a change, so the 72 hours follow.
    case 'EMAIL_VERIFICATION_REQUIRED':
      return 'Confirm your email in Settings first. We send the code there. You can invite an owner 72 hours after you confirm it.';
    default:
      return null;
  }
}
