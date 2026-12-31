import { forgetAllPendingInvites } from '@/lib/business/pending-invite';
import { apiFetch } from '@/lib/session-client';
import { forgetVisit } from '~/native/window';
import { forgetHere } from './forget';

/**
 * Signs them out here. False: nobody at TipMe heard it. `gone`: the account itself was just closed. `onHeard`: it is
 * certain, and nothing here is forgotten yet.
 */
export async function endVisit({
  gone = false,
  onHeard,
}: { gone?: boolean; onHeard?: () => void } = {}): Promise<boolean> {
  const result = await apiFetch('/v1/auth/sign-out', {
    method: 'POST',
    body: {},
  });
  // Only the server's answer ends the visit: without it, whoever holds the phone next would be let in.
  if (!result.ok && result.status !== 401 && !gone) return false;
  onHeard?.();
  forgetAllPendingInvites();
  forgetVisit();
  forgetHere();
  // An invitation link they never answered was theirs, not the next person's.
  location.hash = '';
  return true;
}
