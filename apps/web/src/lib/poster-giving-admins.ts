import { emphasis } from './poster-giving-settlement.ts';

// The poster Admins' decisions as pure functions (the Giving board's G18, 15 Dec 2026: L1 calm list
// under the Giving home's "Set up."). Relative imports only: node --test reads this file. Every
// word is today's (GIVING_COPY.setup.admins).

/**
 * The say line: Pro says today's lead ("Each joins with their own account." highlighted); Free says
 * today's Free limit in its place ("Giving Pro" highlighted), as the board's G18.6 does.
 */
export function adminsSay({
  pro,
  lead,
  freeLimit,
}: {
  pro: boolean;
  lead: string;
  freeLimit: string;
}) {
  return pro
    ? emphasis(lead, 'Each joins with their own account.')
    : emphasis(freeLimit, 'Giving Pro');
}

/** A person's small line: the role, its branch ("at …"), and a lapse's paused line (board G18.5). */
export function adminRoleLine({
  role,
  branch,
  paused,
}: {
  role: string;
  branch: string;
  paused: string;
}): string {
  const who = branch ? `${role} ${branch}` : role;
  return paused ? `${who} · ${paused}` : who;
}
