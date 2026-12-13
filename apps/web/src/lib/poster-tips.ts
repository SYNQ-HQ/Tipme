// The poster Tips' decisions as pure functions (plan 2026-12-13-dashboard-tips-fidelity). Relative
// imports only: node --test reads this file.

export type PosterTipsPhase =
  'failed' | 'loading' | 'none' | 'nomatch' | 'list';

/**
 * Which part of the screen shows, from what the list read says, in the order today's Tips page
 * decides it (tips-view.tsx): a failed first read, no read yet, then an empty list. `none` is no
 * tip at all (no filter, no search); an empty list under a filter or a search is `nomatch`.
 */
export function posterTipsPhase(input: {
  failed: boolean;
  items: unknown[] | null;
  filter: string;
  searched: string;
}): PosterTipsPhase {
  if (input.failed) return 'failed';
  if (input.items === null) return 'loading';
  if (input.items.length > 0) return 'list';
  return input.filter === 'all' && !input.searched ? 'none' : 'nomatch';
}
