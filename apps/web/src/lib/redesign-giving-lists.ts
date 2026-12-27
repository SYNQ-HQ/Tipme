import type {
  GivingAdminRow,
  GivingCategoryRow,
  GivingIcon,
  GivingInvitationRow,
  GivingOrganisationDetail,
  GivingRole,
} from '@tipme/contracts';
import { GIVING_FREE_CATEGORY_LIMIT } from '@tipme/domain';
import type { GivingCode } from './giving/codes.ts';
import { roleLine } from './redesign-giving.ts';
import type { SessionResult } from './session-client.ts';

// Words and rules for What people give to, Branches, Codes and People, redesigned (batch 10,
// approved 27 Dec 2026). Pure, so unit tested. Who may do what, and every limit, is the API's.

/** Under a purpose's name: only what is unusual about it. */
export const purposeNote = (
  { hidden }: Pick<GivingCategoryRow, 'hidden'>,
  branchName: string | null,
): string =>
  [hidden && 'Hidden', branchName && `Only at ${branchName}`]
    .filter(Boolean)
    .join(', ');

export function purposesLine({
  role,
  plan,
  status,
  showing,
  at,
}: Pick<GivingOrganisationDetail, 'role' | 'plan' | 'status'> & {
  showing: number;
  /** A branch admin's branch. */
  at?: string;
}): string {
  if (role === 'branch_admin')
    return `People giving at ${at ?? 'your branch'} choose one of these.`;
  const order = 'People choose one of these when they give, in this order.';
  return plan === 'free' && status !== 'pending'
    ? `${order} ${showing} of ${GIVING_FREE_CATEGORY_LIMIT} showing on Giving Free.`
    : order;
}

const DOES: Record<Exclude<GivingRole, 'owner'>, string> = {
  hq_admin: 'Runs everything except the plan, being verified, and your name.',
  branch_admin:
    'Sees and looks after one branch only: its gifts, purposes and codes.',
  finance: 'Sees gifts, money and reports. Can’t change anything.',
  viewer: 'Sees gifts and reports, but no money. Can’t change anything.',
};
/** What each kind of person can do. The owner is never invited. */
export const roleDoes = (role: Exclude<GivingRole, 'owner'>): string =>
  DOES[role];

const roleAt = (role: GivingRole, branchName: string): string =>
  `${roleLine(role) ?? 'Owner'}${role === 'branch_admin' && branchName ? ` at ${branchName}` : ''}`;

/** Under someone's name. */
export const whoLine = (
  { role, mayWithdraw }: Pick<GivingAdminRow, 'role' | 'mayWithdraw'>,
  branchName: string,
): string =>
  `${roleAt(role, branchName)}${role === 'hq_admin' && mayWithdraw ? ', can withdraw' : ''}`;

const day = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Lagos',
  });

export const invitedLine = (
  {
    role,
    target,
    email,
    expiresAt,
  }: Pick<GivingInvitationRow, 'role' | 'target' | 'email' | 'expiresAt'>,
  branchName: string,
): { who: string; words: string } => ({
  who: target === 'link' ? 'A link you made' : (email ?? 'By email'),
  words: `${roleAt(role, branchName)}. Works until ${day(expiresAt)}`,
});

export interface CodeGroup {
  name: string;
  main: GivingCode;
  purposes: { name: string; icon?: GivingIcon; code: GivingCode }[];
}

/**
 * The codes by place: the whole organisation, then each branch, in the order they come. A branch
 * admin's start at the branch.
 */
export function codeGroups(codes: readonly GivingCode[]): CodeGroup[] {
  const groups: CodeGroup[] = [];
  for (const code of codes) {
    if (code.purpose === undefined)
      groups.push({
        name: code.branch ?? 'The whole organisation',
        main: code,
        purposes: [],
      });
    else
      groups
        .at(-1)
        ?.purposes.push({ name: code.purpose, icon: code.icon, code });
  }
  return groups;
}

/** What a code is for: "Yaba, Books". */
export const codesTitle = ({ label, branch, purpose }: GivingCode): string =>
  [branch, purpose].filter(Boolean).join(', ') || label;

const FAILED = 'That didn’t go through. Please try again.';
const REFUSED: Partial<Record<string, string>> = {
  GIVING_CATEGORY_LIMIT: `Giving Free shows ${GIVING_FREE_CATEGORY_LIMIT}. Hide or remove one first.`,
  GIVING_CATEGORY_NOT_FOUND:
    'That purpose isn’t here any more. Go back and open this again.',
  GIVING_BRANCH_NOT_FOUND:
    'That branch isn’t here any more. Go back and open this again.',
  GIVING_BRANCH_UNAVAILABLE: 'That branch is closed. Choose another.',
  GIVING_ORGANISATION_SUSPENDED:
    'You can’t change this while TipMe has paused your organisation.',
  GIVING_ORGANISATION_NOT_FOUND:
    'You can’t open this organisation any more. Ask its owner.',
  GIVING_PRO_REQUIRED: 'This comes with Giving Pro.',
  GIVING_ADMIN_LIMIT:
    'You have as many people as your plan covers. Remove someone or cancel an invitation first.',
  GIVING_SLUG_TAKEN: 'You already use that address.',
  GIVING_SLUG_RESERVED: 'TipMe keeps that address. Try another.',
  RATE_LIMITED: 'You’ve done this a lot. Try again in an hour.',
  NETWORK: 'You’re offline. Check your connection and try again.',
};
/** Why the API said no, in these screens' own words. */
export const whyRefused = ({
  code,
}: Pick<Extract<SessionResult<unknown>, { ok: false }>, 'code'>): string =>
  REFUSED[code] ?? FAILED;

/** What a form shows after a refusal: words beside the fields it has, else one line under it. */
export function refusedBy(
  result: Pick<
    Extract<SessionResult<unknown>, { ok: false }>,
    'code' | 'fields'
  >,
  words: Partial<Record<string, string>>,
): { fields: Partial<Record<string, string>>; form: string } {
  const { code } = result;
  if (
    words['slug'] &&
    (code === 'GIVING_SLUG_TAKEN' || code === 'GIVING_SLUG_RESERVED')
  )
    return { fields: { slug: whyRefused(result) }, form: '' };
  const wrong =
    code === 'VALIDATION_FAILED'
      ? (result.fields ?? []).filter((field) => words[field])
      : [];
  return wrong.length > 0
    ? {
        fields: Object.fromEntries(wrong.map((field) => [field, words[field]])),
        form: '',
      }
    : { fields: {}, form: whyRefused(result) };
}
