import {
  isLongInviteName,
  isTipInviteCode,
  TIP_INVITE_AMOUNT_MAX_MINOR,
  tipInviteName,
} from '@tipme/contracts/tip-invite';
import { formatNaira } from '../demo-amount.ts';

// The invite pages' words and checks as pure functions (approved on the review board, 28 Dec 2026).
// The server decides everything again; no words here may promise money.

export interface InviteRules {
  minMinor: string;
  amountsMinor: string[];
  days: number;
  maxWaiting: number;
}

const NAME_BAD = 'Use a name, without a link or a phone number.';
const AMOUNT_NONE = 'Choose an amount, or type one.';

const plainAmount = (typed: string) => typed.replace(/[₦,\s]/g, '');

/** Whole naira someone typed, as kobo in a string; null when it isn't. Never through a float. */
export function readAmount(typed: string): string | null {
  const whole = /^0*(\d{1,9})(?:\.0{1,2})?$/.exec(plainAmount(typed))?.[1];
  return whole === undefined ? null : `${whole}00`;
}

/** What is wrong with a typed amount, or null. */
export function amountProblem(
  typed: string,
  rules: Pick<InviteRules, 'minMinor'>,
): string | null {
  const minor = readAmount(typed);
  if (minor === null) {
    const plain = plainAmount(typed);
    if (/^\d+\.\d+$/.test(plain)) return 'Type a whole amount, without kobo.';
    return /^\d{10,}$/.test(plain) ? 'That amount is too big.' : AMOUNT_NONE;
  }
  if (BigInt(minor) < BigInt(rules.minMinor))
    return `The smallest tip is ${formatNaira(rules.minMinor)}.`;
  return BigInt(minor) > BigInt(TIP_INVITE_AMOUNT_MAX_MINOR)
    ? 'That amount is too big.'
    : null;
}

export interface InviteForm {
  recipient: string;
  /** One of the offered amounts in kobo, `other`, or nothing yet. */
  choice: string;
  typed: string;
  name: string;
}
export type InviteProblems = Partial<
  Record<'recipient' | 'amount' | 'typed' | 'name', string>
>;

const nameProblem = (typed: string, missing: string): string | null => {
  if (!typed.trim()) return missing;
  return tipInviteName(typed) === null ? NAME_BAD : null;
};

export const NAME_MISSING = 'Add your name, so they know who it’s from.';

export function findProblems(
  form: InviteForm,
  { rules, asksName }: { rules: InviteRules; asksName: boolean },
): InviteProblems {
  const recipient = nameProblem(form.recipient, 'Add their name.');
  const typed =
    form.choice === 'other' ? amountProblem(form.typed, rules) : null;
  const name = asksName ? nameProblem(form.name, NAME_MISSING) : null;
  return {
    ...(recipient ? { recipient } : {}),
    ...(form.choice ? {} : { amount: AMOUNT_NONE }),
    ...(typed ? { typed } : {}),
    ...(name ? { name } : {}),
  };
}

export interface Failed {
  status: number;
  code: string;
}
/** Why a call didn't work, for someone who can only wait or try again. */
export function failedWords({ status, code }: Failed): string {
  if (status === 0 || code === 'NETWORK')
    return 'We couldn’t reach TipMe. Check your connection, then try again.';
  if (status === 429)
    return 'You’ve tried a lot in a short time. Wait a while, then try again.';
  return 'Something went wrong on our side. Try again in a moment.';
}
export const makeFailed = (failed: Failed) => ({
  title: 'Your invite wasn’t made',
  words: failedWords(failed),
});

/** 11 January, the Lagos date of an instant. */
export const dayMonthOf = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Lagos',
  });

/** Under "Now send it to …". `told`: a page's bell, or an email they left, will tell them. */
export const linkWords = ({
  told,
  endsAt,
}: {
  told: boolean;
  endsAt: string;
}): string =>
  `When their page is ready, ${
    told ? 'we tell you, and you pay then' : 'you can tip them there'
  }. The link works until ${dayMonthOf(endsAt)}.`;

export const inviteLink = (origin: string, code: string): string =>
  `${origin}/i/${code}`;
/** As it is read in a message: without https. What is sent keeps it. */
export const shownLink = (link: string): string =>
  link.replace(/^https?:\/\//, '');

/** What the person invited reads about the one inviting them. A long name isn't repeated. */
export function offerWords(name: string) {
  const long = isLongInviteName(name);
  return {
    tell: `Yes, tell ${long ? 'them' : name}`,
    we: `We tell ${long ? 'them' : name} it’s ready.`,
    pays: `${long ? 'They pay' : `${name} pays`}, and the tip shows in your balance.`,
    decides: `${long ? 'They decide' : `${name} decides`} when your page is ready.`,
  };
}

/**
 * Where a right sign-in code leads when this browser came with an invite. Someone who already has a page
 * says yes on the invite itself; anyone else goes on to make theirs (null: as without an invite).
 */
export function afterCodeWithInvite(result: {
  tipInvite?: { code: string; joined: boolean };
}): string | null {
  const invite = result.tipInvite;
  return invite && !invite.joined && isTipInviteCode(invite.code)
    ? `/i/${invite.code}`
    : null;
}
