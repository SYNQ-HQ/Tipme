import { connection } from 'next/server';
import { API_ORIGIN } from '../profiles-api';
import { developerApiOn } from './developer-api-on';

/**
 * Asks the API at request time (never at build, where there is no API). Not cached here: the
 * frame's own Cache-Control lets browsers keep a page a minute. A failed read is off.
 */
export async function getDeveloperApiOn(): Promise<boolean> {
  await connection();
  try {
    const response = await fetch(`${API_ORIGIN}/health/release`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return false;
    return developerApiOn(((await response.json()) as { data?: unknown }).data);
  } catch {
    return false;
  }
}
