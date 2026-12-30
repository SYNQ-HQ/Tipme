/**
 * Which row of the account an address is in: its parts have addresses of their own, not one under the list's.
 * Null for the list itself, undefined for a page that is not the account's.
 */
export function rowOf(path: string): string | null | undefined {
  const [, page, part] = /^\/dashboard\/([^/]+)(?:\/([^/]+))?/.exec(path) ?? [];
  if (page === 'more') return null;
  if (page === 'settings') return part ?? null;
  if (page === 'pro') return 'plan';
  return page && OWN.includes(page) ? page : undefined;
}
const OWN = ['work', 'help', 'referrals', 'whats-new'];
