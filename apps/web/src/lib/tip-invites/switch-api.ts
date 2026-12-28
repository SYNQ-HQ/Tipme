import { connection } from 'next/server';
import { readPublicRelease } from '../dashboard-poster-switch-api';
import { createSwitchReader } from '../giving/give-poster';
import { tipInvitesOn } from './switch';

/** One reader per web instance: the answer is kept for 15 seconds, as for the public pages. */
const readSwitch = createSwitchReader({
  // The reader's own field name; the switch is tip_invites.
  read: async () => ({
    dashboardPoster: tipInvitesOn(await readPublicRelease()),
  }),
  now: Date.now,
});

/** Read at request time, never at build. A failed read is off; the API checks the switch itself. */
export async function getTipInvitesOn(): Promise<boolean> {
  await connection();
  try {
    return await readSwitch();
  } catch {
    return false;
  }
}
