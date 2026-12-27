import {
  STUDIO_ACCENTS,
  STUDIO_STYLE_IDS,
  STUDIO_STYLES,
  type GivingOrganisationDetail,
  type GivingRole,
  type GivingRouteView,
  type StudioCuratedAccentId,
  type StudioStyleId,
} from '@tipme/contracts';
import { GIVING_ROUTE_COPY } from '@tipme/contracts/copy';
import { formatNaira } from './demo-amount.ts';
import { routeCard, type RouteCardAction } from './giving/giving-route-card.ts';
import { parseNaira } from './money.ts';
import { checkTitle, registerWords } from './redesign-giving-start.ts';
import type { GivingInside } from './redesign-giving.ts';

// Words and rules for Details, the look of the giving page and what people are asked, redesigned
// (batch 10, approved 27 Dec 2026). Pure, so unit tested. Who may do what is the API's.

/** The name of a page inside Details. */
export const insideTitle = (
  inside: GivingInside,
  organisation: Parameters<typeof checkTitle>[0],
): string =>
  inside === 'look'
    ? 'The look of your page'
    : inside === 'ask'
      ? 'What people are asked'
      : checkTitle(organisation);

const styleOf = (id: string): StudioStyleId =>
  (STUDIO_STYLE_IDS as readonly string[]).includes(id)
    ? (id as StudioStyleId)
    : 'classic';

/** "Linen, green": what people see now. Free is Classic, whatever Pro left behind. */
export function lookLine({
  plan,
  studioStyle,
  studioAccent,
}: Pick<
  GivingOrganisationDetail,
  'plan' | 'studioStyle' | 'studioAccent'
>): string {
  if (plan !== 'pro') return STUDIO_STYLES.classic.name;
  const accent = STUDIO_ACCENTS[studioAccent as StudioCuratedAccentId]?.name;
  const { name } = STUDIO_STYLES[styleOf(studioStyle)];
  return accent ? `${name}, ${accent.toLowerCase()}` : name;
}

/** What a style is like. */
export const moodLine = (style: StudioStyleId): string =>
  style === 'classic' ? 'Today’s TipMe page.' : `${STUDIO_STYLES[style].mood}.`;

export const askedLine = (plan: GivingOrganisationDetail['plan']): string =>
  `Their name, amounts to tap${plan === 'pro' ? ', weekly email' : ''}`;

const { account: ACCOUNT } = GIVING_ROUTE_COPY.dashboard;
const OWN_ACCOUNT =
  'Gifts go straight into your organisation’s own account with our payment partner.';
type AccountState = NonNullable<GivingRouteView['directAccount']>['state'];
const ACCOUNTS: Record<
  AccountState,
  { title: string; words: string; also: string; go: string }
> = {
  none: {
    title: 'Set up your account',
    words: `${OWN_ACCOUNT} Set it up to start taking gifts.`,
    also: ACCOUNT.none,
    go: 'Set it up',
  },
  setting_up: {
    title: 'Finish setting up your account',
    words: ACCOUNT.settingUp,
    also: ACCOUNT.settingUp,
    go: 'Carry on',
  },
  needs_action: {
    title: 'Our payment partner needs more from you',
    words: 'Gifts can’t be taken until you add it.',
    also: 'Our payment partner needs more from you to finish your own account.',
    go: 'Add it',
  },
  ready: {
    title: 'Your account is ready',
    words: OWN_ACCOUNT,
    also: ACCOUNT.ready,
    go: '',
  },
  unavailable: {
    title: 'Your own account isn’t open here yet',
    words: 'Gifts can’t be taken until it is.',
    also: ACCOUNT.unavailable,
    go: '',
  },
};

/** How gifts reach the organisation, which TipMe sets, and what its own account needs. */
export function routeTold(
  view: GivingRouteView,
  role: GivingRole,
): {
  /** Under its name in the list. */
  now: string;
  title: string;
  words: string;
  /** An account of its own while TipMe still collects: nothing waits for it. */
  also: string | null;
  needsYou: boolean;
  /** Someone else's to do. */
  ownerDoes: boolean;
  go: { words: string; action: RouteCardAction } | null;
  /** Its state can be read again. */
  again: boolean;
} {
  const collects = view.route === 'collect';
  const state = view.directAccount?.state;
  const account = state && ACCOUNTS[state];
  const action = routeCard(view, role).account?.action ?? null;
  const waits =
    state === 'none' || state === 'setting_up' || state === 'needs_action';
  const owner = role === 'owner';
  return {
    now:
      collects || !account
        ? collects
          ? 'TipMe collects them, then you withdraw'
          : 'Into your organisation’s own account'
        : account.title,
    title: collects || !account ? 'How gifts reach you' : account.title,
    words: collects
      ? 'Gifts go into your TipMe balance first. To move them to your bank, open the Money page and withdraw.'
      : (account?.words ?? OWN_ACCOUNT),
    also: collects && account ? account.also : null,
    needsYou: !collects && owner && waits,
    ownerDoes: !owner && waits,
    go:
      account && (action === 'set_up' || action === 'continue')
        ? { words: account.go, action }
        : null,
    again: state === 'setting_up' || state === 'needs_action',
  };
}

/** Beside each of the three amounts: what stops it, or nothing. */
export const amountProblems = (
  picks: readonly string[],
  minimumMinor: bigint,
): string[] =>
  picks.map((pick) => {
    const minor = parseNaira(pick.trim());
    if (minor === null) return 'Use numbers, like 5,000.';
    return BigInt(minor) < minimumMinor
      ? `At least ${formatNaira(minimumMinor)}.`
      : '';
  });

/** A refused field, in the approved screens' words. The name's are today's. */
export const profileWords = (
  field: string,
  said: string | undefined,
): string | undefined => (field === 'name' ? said : registerWords(field, said));
