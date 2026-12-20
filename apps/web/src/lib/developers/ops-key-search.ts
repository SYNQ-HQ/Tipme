import { looksLikeWholeKey, type KeyLookupStart } from '@tipme/contracts';

// Ops → Developers' pure words and checks (public API step 10, boards O1–O4), apart from the calls so
// they can be tested alone. The key lookup never sends anything shaped like a whole key (decision 4).

/** How the lookup was asked: a start and last four, or a key id (`key_…`). */
export type KeySearch =
  { start: KeyLookupStart; last4: string } | { keyId: string };

export const WHOLE_KEY_WORDS =
  'That looked like a whole key, so it was cleared and not sent. Use only the last four characters. If a key has leaked, revoke it here and ask the owner to make a new one.';

/** What the field holds, read as the board's search: a whole key is refused, never sent. */
export function readKeySearch(
  start: KeyLookupStart | 'key_',
  text: string,
): KeySearch | 'whole_key' | 'too_short' {
  const value = text.trim();
  if (looksLikeWholeKey(value)) return 'whole_key';
  if (start === 'key_') {
    const id = value.startsWith('key_') ? value : `key_${value}`;
    return /^key_[0-9A-Za-z]{24}$/.test(id) ? { keyId: id } : 'too_short';
  }
  return /^[0-9A-Za-z]{4}$/.test(value) ? { start, last4: value } : 'too_short';
}

/** The query string the lookup sends: never more than a start and four characters, or a key id. */
export function keySearchQuery(search: KeySearch): string {
  return 'keyId' in search
    ? new URLSearchParams({ keyId: search.keyId }).toString()
    : new URLSearchParams({
        start: search.start,
        last4: search.last4,
      }).toString();
}

/** A key as staff see it: how it starts, dots, its last four. */
export const maskedKey = (start: string, last4: string) =>
  `${start}••••${last4}`;

/** A cut to less than half the value in force asks for a second tick (decision 5). */
export const isBigCut = (from: number, to: number) => to * 2 < from;

/** Errors per 10,000 calls as a percentage: "4.2%", "0%". */
export function percentOf(bps: number): string {
  const tenths = Math.round(bps / 10);
  return `${Math.floor(tenths / 10)}${tenths % 10 ? `.${tenths % 10}` : ''}%`;
}
