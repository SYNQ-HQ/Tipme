import type {
  GivingRole,
  GivingOrganisationDetail,
  OrganisationBankView,
} from '@tipme/contracts';
import { givingMay } from '@tipme/domain';
import { mayReadSettlement } from './giving/giving-settlement-view.ts';

// Words and rules for the redesigned Giving (batch 9, approved 27 Dec 2026). Pure, so unit tested.
// Who may do what is the domain's (givingMay); every amount and count is the API's.

const setsUp = (role: GivingRole) => givingMay(role, 'edit_profile');
/** A branch admin runs its own branch's purposes and code. */
const choosesPurposes = (role: GivingRole) =>
  givingMay(role, 'manage_org_categories') || role === 'branch_admin';
const runsPlaces = (role: GivingRole) =>
  givingMay(role, 'manage_branches_admins');
const everyone = () => true;

export const GIVING_PARTS = [
  { id: 'given', title: 'Given', shows: everyone },
  { id: 'gifts', title: 'Gifts', shows: everyone },
  { id: 'money', title: 'Money', shows: mayReadSettlement },
  { id: 'cats', title: 'What people give to', shows: choosesPurposes },
  { id: 'branches', title: 'Branches', shows: runsPlaces },
  { id: 'codes', title: 'Codes', shows: choosesPurposes },
  { id: 'people', title: 'People', shows: runsPlaces },
  { id: 'reports', title: 'Reports', shows: everyone },
  {
    id: 'log',
    title: 'What changed',
    shows: (role: GivingRole) => givingMay(role, 'view_all'),
  },
  {
    id: 'plan',
    title: 'Plan',
    shows: (role: GivingRole) => givingMay(role, 'manage_verification_plan'),
  },
  { id: 'details', title: 'Details', shows: setsUp },
] as const;
export type GivingPart = (typeof GIVING_PARTS)[number]['id'];

export const givingPartsFor = (role: GivingRole) =>
  GIVING_PARTS.filter((part) => part.shows(role));

/** Today's section names: mails, the bell and the checkout lead to these. */
const OLD_PLACES: ReadonlyMap<string, GivingPart> = new Map([
  ['overview', 'given'],
  ['categories', 'cats'],
  ['admins', 'people'],
  ['bank', 'money'],
  ['settlement', 'money'],
  ['verification', 'details'],
  ['profile', 'details'],
  ['look', 'details'],
  ['route', 'details'],
  ['settings', 'details'],
]);

/** The part an address opens; null for none (the list on a phone, Given on a computer). */
export function givingPartOf(hash: string): GivingPart | null {
  const name = hash.replace(/^#/, '');
  return (
    GIVING_PARTS.find((part) => part.id === name)?.id ??
    OLD_PLACES.get(name) ??
    null
  );
}

export type GivingInside = 'check' | 'look' | 'ask';
/** The page inside Details that an address opens: mails and notices lead to today's names. */
export const givingInside = (hash: string): GivingInside | null =>
  hash === '#verification'
    ? 'check'
    : hash === '#look'
      ? 'look'
      : hash === '#settings'
        ? 'ask'
        : null;

/** Said beside the name to everyone but the owner. */
export const roleLine = (role: GivingRole): string | null =>
  ({
    owner: null,
    hq_admin: 'HQ admin',
    branch_admin: 'Branch admin',
    finance: 'Finance',
    viewer: 'Viewer',
  })[role];

export type GivingNotice =
  'paused' | 'setup' | 'checking' | 'more' | 'bank' | 'naming' | 'fresh';

/** The one thing said above every part: what stands in the way of taking gifts, or that nothing does. */
export function givingNotice({
  status,
  verification,
  role,
  bank,
  gifts,
  taking,
}: Pick<GivingOrganisationDetail, 'status' | 'verification' | 'role'> & {
  /** Null when there is none; undefined until read. */
  bank: Pick<OrganisationBankView, 'nameCheck'> | null | undefined;
  /** Whether anyone has given yet; null until read. */
  gifts: boolean | null;
  /** Whether the giving page takes gifts now, by its own read; null until read. */
  taking: boolean | null;
}): GivingNotice | null {
  if (status === 'suspended') return 'paused';
  if (!setsUp(role)) return null;
  if (status === 'pending')
    return verification === 'submitted'
      ? 'checking'
      : verification === 'more_needed'
        ? 'more'
        : 'setup';
  if (bank === null) return role === 'owner' ? 'bank' : null;
  if (bank?.nameCheck === 'review' && taking === false) return 'naming';
  return bank && taking === true && gifts === false ? 'fresh' : null;
}

/** The steps before gifts. Creating an organisation gives it its first purposes, so that is done. */
export function setupSteps(
  verification: GivingOrganisationDetail['verification'],
): {
  id: 'purposes' | 'send' | 'check' | 'bank';
  state: 'done' | 'now' | 'later';
}[] {
  const sent = verification === 'submitted';
  return [
    { id: 'purposes', state: 'done' },
    { id: 'send', state: sent ? 'done' : 'now' },
    { id: 'check', state: sent ? 'now' : 'later' },
    { id: 'bank', state: 'later' },
  ];
}

/** Under each part's name in the list a phone opens. Empty until it is known. */
export function givingHubLines({
  plan,
  branchesOn,
  showing,
  people,
  gifts,
}: Pick<GivingOrganisationDetail, 'plan' | 'branchesOn'> & {
  /** Purposes people can choose now; null until read. */
  showing: number | null;
  /** Who helps run it, the owner included; null until read. */
  people: number | null;
  gifts: boolean | null;
}): Record<GivingPart, string> {
  return {
    given: '',
    gifts: gifts === false ? 'None yet' : '',
    money: '',
    cats: showing === null ? '' : `${showing} showing`,
    branches:
      plan === 'free'
        ? 'Part of Giving Pro'
        : branchesOn
          ? 'Your places'
          : 'Off',
    codes: 'See and print them',
    people:
      people === null ? '' : people === 1 ? 'Only you' : `${people} people`,
    reports:
      plan === 'free' ? 'Part of Giving Pro' : 'Any dates, to print or save',
    log: 'Who did what',
    plan: plan === 'pro' ? 'Giving Pro' : 'Giving Free',
    details: 'Logo, name, look, contact',
  };
}
