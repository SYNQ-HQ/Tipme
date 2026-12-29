/*
 * Inviting someone who isn't on TipMe to get a tip (owner, 28 Dec 2026): the rules and words the invite
 * pages, the API and the worker share. No zod here: the public pages load it alone through
 * `@tipme/contracts/tip-invite`. No money is taken or held by an invite, and no words here may say so.
 */
import { cleanThanksLine, hasContactDetails, hasLink } from './text-rules.js';

/** A name on an invite, counted in code points like Postgres `char_length`. */
export const TIP_INVITE_NAME_MAX = 60;
/** The most an invite can name: what a tip link's `?amount=` can carry (nine digits of naira). */
export const TIP_INVITE_AMOUNT_MAX_MINOR = 99_999_999_900;

/** 128 random bits in base64url. */
const CODE = /^[A-Za-z0-9_-]{22}$/;
export const isTipInviteCode = (value: unknown): value is string =>
  typeof value === 'string' && CODE.test(value);

/**
 * A name as it may stand on an invite: cleaned, 1 to 60 characters, and no link, email or phone
 * number. Null when it may not.
 */
export function tipInviteName(raw: string): string | null {
  const name = cleanThanksLine(raw);
  const length = Array.from(name).length;
  if (length < 1 || length > TIP_INVITE_NAME_MAX) return null;
  return hasLink(name) || hasContactDetails(name) ? null : name;
}

const SHORT_NAME = 24;
/** A name short enough for a sentence or a button: whole up to 24 characters, else its first word. */
export function shortInviteName(name: string): string {
  if (Array.from(name).length <= SHORT_NAME) return name;
  const first = Array.from(name.split(' ')[0] ?? name);
  return first.length <= SHORT_NAME
    ? first.join('')
    : `${first.slice(0, SHORT_NAME - 1).join('')}…`;
}
/** Too long to say again and again: the pages say "they" instead. */
export const isLongInviteName = (name: string): boolean =>
  shortInviteName(name) !== name;

/** The message a supporter sends, up to where the link goes. `amount` is already worded (₦5,000). */
export const tipInviteMessage = (input: {
  recipientName: string;
  amount: string;
}): string =>
  `Hi ${shortInviteName(input.recipientName)}, I’d like to tip you ${input.amount} on TipMe. Make your page here and I’ll send it: `;

/** In the bell, to a supporter with an account. */
export const TIP_INVITE_NOTIFICATION_KINDS = ['tip_invite_ready'] as const;
export const notificationKindIsTipInvite = (kind: string): boolean =>
  (TIP_INVITE_NOTIFICATION_KINDS as readonly string[]).includes(kind);
export const TIP_INVITE_NOTICE = {
  title: (name: string) => `${shortInviteName(name)}’s page is ready`,
  body: (amount: string) =>
    `You said you’d like to tip them ${amount}. You can do it from their page.`,
  see: 'See your invites',
};
