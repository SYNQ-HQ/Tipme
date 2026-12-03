import type { MyProfile } from '@tipme/contracts';
import { STANDARD_TIP_PRESETS_MINOR } from '@tipme/domain';

/*
 * After staff reset a page (spec 2026-11-27 §3.3, §7.3): until it goes live again the dashboard
 * shows the setup steps from the start, whatever the tips and balance, headed "Your page isn't set
 * up yet". The payment step and "Put your page online" are the dashboard's existing ones.
 */

/** Which setup block the dashboard home shows. */
export function homeSetup(input: {
  afterReset: MyProfile['afterReset'];
  firstDay: boolean;
}): 'reset' | 'first-day' | 'none' {
  if (input.afterReset) return 'reset';
  return input.firstDay ? 'first-day' : 'none';
}

export interface ResetSetupStep {
  id: 'name' | 'username' | 'photo' | 'amounts';
  title: string;
  done: boolean;
  href: string;
  action: string;
}

const STANDARD = STANDARD_TIP_PRESETS_MINOR.map(String);

/** A Pro page's own amounts differ from the standard ones every Free page shows. */
const ownAmounts = (presets: readonly string[] | undefined) =>
  presets !== undefined &&
  (presets.length !== STANDARD.length ||
    presets.some((amount, index) => amount !== STANDARD[index]));

/** The page's own steps, in order, before the payment step and going live. */
export function resetSetupSteps(
  profile: Pick<
    MyProfile,
    | 'handle'
    | 'displayName'
    | 'avatarPath'
    | 'plan'
    | 'tipAmounts'
    | 'afterReset'
  >,
): ResetSetupStep[] {
  const steps: ResetSetupStep[] = [
    {
      id: 'name',
      title: 'Add your name',
      // A reset leaves the handle as the name placeholder (spec §3.2).
      done: profile.displayName !== profile.handle,
      href: '/dashboard/settings#page',
      action: 'Edit page',
    },
  ];
  if (profile.afterReset?.freeRename)
    steps.push({
      id: 'username',
      title: 'Change your username (free, once)',
      done: false,
      // The username card's anchor in Settings, as the take-back banner links to it.
      href: '/dashboard/settings#handle',
      action: 'Change username',
    });
  steps.push({
    id: 'photo',
    title: 'Add a photo',
    done: Boolean(profile.avatarPath),
    href: '/dashboard/settings#photo',
    action: 'Edit page',
  });
  if (profile.plan === 'pro')
    steps.push({
      id: 'amounts',
      title: 'Choose your tip amounts',
      done: ownAmounts(profile.tipAmounts?.presetsMinor),
      href: '/dashboard/settings#tip-amounts',
      action: 'Edit page',
    });
  return steps;
}

/**
 * Whether Settings offers a free username change: after TipMe gave the page a username, or after a
 * reset until the free change is used or the page goes live. A take-back of the current name wins.
 */
export function freeUsernameChangeOffered(
  profile: Pick<
    MyProfile,
    'usernameFreeChange' | 'afterReset' | 'usernameTakeBack'
  >,
): boolean {
  if (profile.usernameTakeBack?.kind === 'current') return false;
  return Boolean(profile.usernameFreeChange || profile.afterReset?.freeRename);
}
