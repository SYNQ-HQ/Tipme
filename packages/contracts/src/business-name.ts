import { z } from 'zod';
import { opsReasonSchema } from './ops.js';
import { cleanThanksLine, hasContactDetails, hasLink } from './text-rules.js';

// Business Pro's new names (board batch 49, owner 1 Jan 2027; ADR-0030): a verified business asks for a
// new name, staff check it, and only then do customers see it. Its address never changes.

/** Approved changes in any 12 months. One that was refused or cancelled doesn't count. */
export const BUSINESS_NAME_CHANGES_A_YEAR = 3;
export const BUSINESS_NAME_LIMIT = 80;

export const businessNameChangeSchema = z
  .object({
    name: z
      .string()
      .max(BUSINESS_NAME_LIMIT * 8)
      .transform(cleanThanksLine)
      .refine(
        (name) =>
          name.length > 0 && Array.from(name).length <= BUSINESS_NAME_LIMIT,
        { message: `1 to ${BUSINESS_NAME_LIMIT} characters.` },
      )
      .refine((name) => !hasLink(name) && !hasContactDetails(name), {
        message: 'No links, emails or phone numbers.',
      }),
  })
  .strict();
export type BusinessNameChangeInput = z.infer<typeof businessNameChangeSchema>;

/** Why staff refuse a name, as the owners read it. Staff's own note stays in the audit log. */
export const BUSINESS_NAME_REFUSALS = {
  other_business: 'It looks like another business’s name.',
  not_yours: 'It doesn’t look like your business’s name.',
  not_allowed: 'It has words we can’t show.',
} as const;
export type BusinessNameRefusal = keyof typeof BUSINESS_NAME_REFUSALS;
export const BUSINESS_NAME_REFUSAL_IDS = Object.keys(
  BUSINESS_NAME_REFUSALS,
) as [BusinessNameRefusal, ...BusinessNameRefusal[]];

export const opsNameRefusalSchema = opsReasonSchema
  .extend({ refusal: z.enum(BUSINESS_NAME_REFUSAL_IDS) })
  .strict();
export type OpsNameRefusalRequest = z.infer<typeof opsNameRefusalSchema>;

const LAGOS_MS = 60 * 60 * 1000;
/** The same day a year on, from its first moment in Lagos: what an owner is told is a day. */
const aYearAfter = (at: Date) => {
  const day = new Date(at.getTime() + LAGOS_MS);
  return new Date(
    Date.UTC(day.getUTCFullYear() + 1, day.getUTCMonth(), day.getUTCDate()) -
      LAGOS_MS,
  );
};

/** What is left of the three, and with none left, when the next one opens. */
export function nextNameChange(
  approvedAt: readonly Date[],
  now: Date,
): { left: number; nextOn: string | null } {
  const frees = approvedAt
    .map(aYearAfter)
    .filter((free) => free > now)
    .sort((a, b) => a.getTime() - b.getTime());
  const left = Math.max(0, BUSINESS_NAME_CHANGES_A_YEAR - frees.length);
  return {
    left,
    nextOn:
      left === 0
        ? frees[frees.length - BUSINESS_NAME_CHANGES_A_YEAR]!.toISOString()
        : null,
  };
}

/** A business's new name as its owners see it. */
export interface BusinessNameState {
  left: number;
  nextOn: string | null;
  /** The one with TipMe now. */
  waiting: { id: string; name: string } | null;
  /** The last one asked for, when staff refused it in the last 30 days. */
  refused: { name: string; refusal: BusinessNameRefusal } | null;
  /** A bank account checked against the name: a new name has it checked again. */
  bankChecked: boolean;
}

/** The name waiting for staff. */
export interface OpsBusinessNameChange {
  id: string;
  name: string;
  askedAt: string;
  /** Other businesses already called this, verified or not. */
  sameName: { id: string; name: string; slug: string }[];
}

/** What staff decided, to each of the business's owners. */
export const BUSINESS_NAME_NOTICES = {
  approved: (name: string, bankAgain: boolean) => ({
    title: `Your business is now called ${name}`,
    body: `Customers see it now. Your address and printed codes still work.${bankAgain ? ' Add your bank account again before you withdraw, so we can check it.' : ''}`,
  }),
  refused: (name: string, refusal: BusinessNameRefusal) => ({
    title: `“${name}” wasn’t approved`,
    body: `${BUSINESS_NAME_REFUSALS[refusal]} This didn’t use one of your ${BUSINESS_NAME_CHANGES_A_YEAR} changes.`,
  }),
} as const;
