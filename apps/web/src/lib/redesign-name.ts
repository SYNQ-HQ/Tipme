import {
  BUSINESS_NAME_CHANGES_A_YEAR,
  businessNameChangeSchema,
  type BusinessNameState,
  type BusinessPlanName,
} from '@tipme/contracts';

// Words and rules for Business Pro's new names in the dashboard (board batch 49, approved 1 Jan 2027;
// ADR-0030). Pure, so unit tested. Who may change one, and when, is the API's to decide.

/** Under the name: the way to change it, the plan it comes with, or nothing while TipMe checks one. */
export function nameLine(
  plan: BusinessPlanName | undefined,
  { waiting }: BusinessNameState,
): 'change' | 'plan' | 'none' {
  if (waiting) return 'none';
  return plan === 'pro' ? 'change' : 'plan';
}

export const ALL_USED = `You’ve used all ${BUSINESS_NAME_CHANGES_A_YEAR} changes`;

/** Why a name can't be sent; null when it can. */
export function nameProblem(typed: string, now: string): string | null {
  if (!typed.trim()) return 'Enter the new name.';
  const read = businessNameChangeSchema.safeParse({ name: typed });
  if (!read.success) return 'Links, emails and phone numbers can’t go here.';
  return read.data.name === now ? 'That’s its name now.' : null;
}

/** What the API refused. */
export function nameAnswer(code: string): string {
  switch (code) {
    case 'BUSINESS_NAME_WAITING':
      return 'TipMe is already checking a new name.';
    case 'BUSINESS_NAME_LIMIT':
      return `${ALL_USED}.`;
    case 'BUSINESS_PRO_REQUIRED':
      return 'New names come with Business Pro.';
    case 'RATE_LIMITED':
      return 'That’s a lot of tries. Wait a few minutes, then try again.';
    default:
      return 'That didn’t send. Please try again.';
  }
}

/** "14 May 2027", in Lagos. */
export const nameDay = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));
