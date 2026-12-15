// The poster "How gifts reach you" decisions (the Giving board's G14, 15 Dec 2026), pure so node
// --test reads them. Relative imports only.

/**
 * The route's name, big (board .gword): labels for the two routes, approved by the owner with the
 * board on 15 Dec 2026. Today's sentence for the route stays under it.
 */
const WORDS = { collect: 'You collect', direct: 'Direct' } as const;

export const routeWord = (route: 'direct' | 'collect'): string => WORDS[route];

/** The slip for the organisation's own account (board .gslip): ready is done, not open unsure. */
export function routeTone(
  state: 'none' | 'setting_up' | 'needs_action' | 'ready' | 'unavailable',
): 'done' | 'unsure' | 'waiting' {
  if (state === 'ready') return 'done';
  return state === 'unavailable' ? 'unsure' : 'waiting';
}
