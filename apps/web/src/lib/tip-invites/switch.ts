// Relative imports only: node --test reads this file.

/**
 * Whether people can invite someone who isn't on TipMe (the tip_invites switch, 28 Dec 2026), from the
 * API's public /health/release. Anything unreadable, an older API's silence included, is off.
 */
export function tipInvitesOn(release: unknown): boolean {
  return (
    typeof release === 'object' &&
    release !== null &&
    (release as { tipInvites?: unknown }).tipInvites === true
  );
}
