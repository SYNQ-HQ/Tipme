import { cacheLife } from 'next/cache';
import { openRoles } from './careers';

/**
 * Which roles are open right now. Cached for at most 15 minutes, so the pages stay cheap and still drop a role
 * within 15 minutes of its closing day (reading the clock outside a cache would make them render per request).
 */
export async function openSlugsNow(): Promise<string[]> {
  'use cache';
  // A role past its closing day must stop showing within 15 minutes: nothing stale is served after
  // `expire`, and the entry is refreshed in the background from `revalidate`.
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  return openRoles(new Date()).map((role) => role.slug);
}
