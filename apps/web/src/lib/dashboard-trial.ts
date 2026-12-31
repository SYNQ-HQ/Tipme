import {
  DASHBOARD_TRIAL_COOKIE,
  type DashboardTrialGroup,
  type MyDashboardPreview,
  type TrialAbout,
  type TrialCard,
} from '@tipme/contracts';
import {
  previewCookieSettings,
  previewRefreshNeeded,
} from './dashboard-preview.ts';
import type { RedesignDrawnBy } from './dashboard-redesign.ts';

// The side-by-side trial of the redesigned dashboard (25 Dec 2026), as pure functions. Relative
// imports only: node --test reads this file. The ticket works as the poster preview's does
// (dashboard-preview.ts), in a cookie of its own.

/**
 * The preview cookie's settings, but sent only on /dashboard addresses: the server never even
 * receives it on a public page, so a trial can't change one.
 */
export const trialCookieSettings = (host: string) => ({
  ...previewCookieSettings(host),
  name: DASHBOARD_TRIAL_COOKIE,
  path: '/dashboard',
});

/**
 * What the shell does with the cookie: keep (renew) a ticket whenever one is issued; clear one held by
 * somebody who shouldn't have it, whether or not it drew anything; otherwise nothing, so nobody else
 * sends a request they didn't before.
 */
export function trialCookieAction(
  held: boolean,
  answer: MyDashboardPreview,
): 'set' | 'clear' | 'none' {
  if (answer.trial?.ticket) return 'set';
  return held ? 'clear' : 'none';
}

/** Whether the server drew the wrong dashboard for this person: never when it is on for everyone. */
export function trialRefreshNeeded(
  drawnBy: RedesignDrawnBy,
  answer: MyDashboardPreview,
): boolean {
  return answer.trial
    ? answer.trial.useNew !== (drawnBy !== null)
    : drawnBy === 'trial';
}

/**
 * The question card to show, once the page is drawn as this person's own dashboard. A browser's first
 * load can draw the other one and draw again: a card there would go, with what they had answered.
 */
export function trialCardNow(
  answer: MyDashboardPreview | null,
  drawn: { poster: boolean; redesignBy: RedesignDrawnBy },
): TrialCard | null {
  if (
    !answer?.feedback ||
    trialRefreshNeeded(drawn.redesignBy, answer) ||
    previewRefreshNeeded(drawn.poster, answer)
  )
    return null;
  return answer.feedback;
}

/** The toggle's words: one switch, named the same on both dashboards. */
export const trialSwitchWords = (useNew: boolean) => ({
  label: 'Use the new dashboard',
  hint: useNew
    ? 'Turn this off to use the old dashboard. You can turn it on again any time.'
    : 'You’re on the old dashboard. Turn this on to use the new one again.',
});

export const TRIAL_GROUP_NAME: Record<DashboardTrialGroup, string> = {
  new: 'New dashboard',
  old: 'Old dashboard',
};

/** Ops: what an answer was about. */
export const TRIAL_ABOUT_NAME: Record<TrialAbout, string> = {
  ...TRIAL_GROUP_NAME,
  app: 'Phone app',
};

/** Ops: one person, told apart from another whose masked address looks the same. */
export const trialPersonName = (person: {
  id: string;
  email: string;
  handle: string | null;
}): string =>
  person.handle
    ? `${person.email} (@${person.handle})`
    : `${person.email} (entry …${person.id.slice(-6)})`;

/** Ops: what the list can say about them now; null when there is nothing to add. */
export const trialPersonNow = (person: {
  account: boolean;
  useNew: boolean | null;
}): string | null => {
  if (!person.account) return 'No account with this email';
  if (person.useNew === null) return null;
  return person.useNew
    ? 'Choosing the new dashboard now'
    : 'Went back to the old dashboard';
};

/** Ops: each group with its people and how many there are. */
export const trialGroups = <T extends { group: DashboardTrialGroup }>(
  people: readonly T[],
) =>
  (['new', 'old'] as const).map((group) => {
    const mine = people.filter((person) => person.group === group);
    return {
      group,
      title: `${TRIAL_GROUP_NAME[group]}: ${mine.length} ${mine.length === 1 ? 'person' : 'people'}`,
      people: mine,
    };
  });

/** Ops: the words under "Side-by-side trial", with the switch off or on. */
export const trialListHint = (switchOn: boolean): string =>
  switchOn
    ? 'The switch is on, so everyone sees the redesigned dashboard and nobody has a choice. These groups count again once it is off.'
    : 'While the switch is off, people signed in with a verified email in the new group see the redesigned dashboard, and can go back to the old one and return. The old group keeps the dashboard it has now and isn’t told. Public pages don’t change for anyone.';
