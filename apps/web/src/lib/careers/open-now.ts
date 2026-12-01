import { cacheLife } from 'next/cache';
import { openRoles } from './careers';

/**
 * Which roles are open right now. Cached for an hour, so the pages stay static and still drop a role
 * soon after its closing day (reading the clock outside a cache would make them render per request).
 */
export async function openSlugsNow(): Promise<string[]> {
  'use cache';
  cacheLife('hours');
  return openRoles(new Date()).map((role) => role.slug);
}
