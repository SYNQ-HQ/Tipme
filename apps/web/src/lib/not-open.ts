/** What "Let them know" shares: only what the person who shares it saw. */
export const NOT_OPEN_NOTE =
  'I tried to tip you on TipMe, but your page didn’t open.';

/**
 * The username someone typed, with or without its "@", or from a whole link they pasted. Null when
 * it can't be one, so a page is never asked for with a name no page has.
 */
export function typedUsername(typed: string): string | null {
  const last = typed.trim().split('@').at(-1) ?? '';
  const name = last.replace(/[/?#].*$/, '').toLowerCase();
  return /^[a-z0-9_]{3,30}$/.test(name) ? name : null;
}
