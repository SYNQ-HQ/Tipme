import type {
  InvitationPreview,
  MyMembership,
  ShareAgreementView,
} from '@tipme/contracts';

// Words for the redesigned Work (batch 4, approved 24 Dec 2026). Pure, so unit tested.

/** Whether customers can tip this person at this place now. */
export const takesTips = (membership: MyMembership): boolean =>
  membership.business.status === 'verified' && !membership.tipsPaused;

/** The shift card's words. `since` is the clock time the shift began, when it's known. */
export function shiftWords(
  membership: MyMembership,
  shift: { on: boolean; since: string | null },
): { title: string; small: string } {
  const name = membership.business.name;
  if (shift.on)
    return {
      title: shift.since ? `You’re on since ${shift.since}` : 'You’re on',
      small: 'Customers see you first. It ends by itself after 14 hours.',
    };
  if (takesTips(membership))
    return {
      title: 'You’re not on right now',
      small:
        'While you’re on, customers see you first. It ends by itself after 14 hours.',
    };
  // Never says why: the person can only ask the business (owner, 24 Dec 2026).
  if (membership.business.status === 'verified')
    return {
      title: 'Your tips are paused here',
      small: `You’re still on the team. Ask ${name} when they’ll be back on. Your own page still takes tips, and your balance is yours.`,
    };
  return {
    title:
      membership.business.status === 'pending'
        ? 'Waiting for TipMe'
        : 'This business is paused',
    small: 'Tips there are off for now, so you can’t start.',
  };
}

/** Why the code can't be shown yet. */
export function noCodeWords(membership: MyMembership): string {
  const { name, status } = membership.business;
  if (status === 'verified')
    return 'It works again when your tips are back on.';
  return status === 'pending'
    ? `Ready to download once TipMe verifies ${name}.`
    : `It works again when ${name} is back on.`;
}

/** An invitation: where, and what saying yes means. */
export function inviteWords(invitation: InvitationPreview): {
  title: string;
  small: string;
} {
  const title = invitation.locationName
    ? `${invitation.businessName}, ${invitation.locationName}`
    : invitation.businessName;
  if (invitation.kind === 'staff')
    return {
      title,
      small:
        'They want you to receive tips there. Tips go to your own balance, and you can leave any time.',
    };
  const job =
    invitation.role === 'owner'
      ? 'They want you to help run it, as an owner.'
      : 'They want you to manage this place.';
  return {
    title,
    small: `${job} Your own tips still go to your own balance, and you can step down any time.`,
  };
}

/** The splits agreed at one place, in words; one not started yet says from when. */
export function shareLines(
  agreed: readonly ShareAgreementView[],
  day: (iso: string) => string,
): string[] {
  if (agreed.length === 0) return ['You keep all your tips here'];
  return agreed.map((view) =>
    view.state !== 'in_force'
      ? `From ${day(view.startsOn)} you keep ${view.youKeepPercent}%`
      : view.youKeepPercent === 100
        ? 'You keep all your tips here'
        : `You keep ${view.youKeepPercent}% of what you receive here`,
  );
}

/** How customers see someone at a place: "with your photo" only when there is one (28 Dec 2026). */
export function shownLine(
  { shownName, showPhoto }: Pick<MyMembership, 'shownName' | 'showPhoto'>,
  hasPhoto: boolean,
): string {
  const photo = !showPhoto
    ? 'without your photo'
    : hasPhoto
      ? 'with your photo'
      : 'no photo yet';
  return `${shownName}, ${photo}`;
}
