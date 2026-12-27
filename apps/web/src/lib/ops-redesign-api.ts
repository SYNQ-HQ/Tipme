import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { readDashboardRelease } from './dashboard-poster-switch-api';
import { redesignPreview } from './dashboard-redesign';
import { OPS_REDESIGN_COOKIE, opsRedesignOn } from './ops-redesign';

/**
 * Whether this request draws the redesigned admin (the ops_redesign switch, owner, 27 Dec 2026), read
 * on the server from the same /health/release answer as the poster's switch. Unreadable is off.
 */
export async function getOpsRedesignOn(): Promise<boolean> {
  await connection();
  try {
    if (
      process.env.DASHBOARD_REDESIGN_PREVIEW &&
      redesignPreview(
        process.env.DASHBOARD_REDESIGN_PREVIEW,
        (await cookies()).get(OPS_REDESIGN_COOKIE)?.value,
      )
    )
      return true;
    return opsRedesignOn(await readDashboardRelease());
  } catch {
    return false;
  }
}
