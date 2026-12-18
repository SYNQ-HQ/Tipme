import type { OpsCollectReserve } from '@tipme/contracts';

export interface CollectPausedNotice {
  title: string;
  body: string;
  action: { label: string; href: string };
}

/**
 * The Ops banner while You collect sign-ups are paused: an open `collect_invariant_broken` issue
 * (TipMe's partner balance below what it holds for recipients) makes every new sign-up undecided,
 * so it is collected by its own account. Null when nothing is paused, nothing was read, or an older
 * API doesn't say.
 */
export function collectPausedNotice(
  reserve: Partial<Pick<OpsCollectReserve, 'signupsPaused'>> | null | undefined,
): CollectPausedNotice | null {
  const paused = reserve?.signupsPaused;
  if (!paused) return null;
  return {
    title: 'You collect sign-ups are paused',
    body: 'TipMe’s balance is below what it holds for recipients, so new sign-ups go to account collects until it’s resolved. The issue closes itself once two readings in a row cover what is held.',
    action: {
      label: 'Open the issue',
      href: `/ops/issues/${encodeURIComponent(paused.issueId)}`,
    },
  };
}
