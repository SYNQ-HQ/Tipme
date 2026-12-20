import {
  DEVELOPER_LIMIT_LABELS,
  DEVELOPER_PLAN_LABELS,
  looksLikeWholeKey,
  type DeveloperLimitName,
  type DeveloperPlan,
  type KeyLookupStart,
} from '@tipme/contracts';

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

/** People, searched for the owner's handle (board O2 "Open the owner in People"). */
export function peopleHref(handle: string | null): string {
  return handle
    ? `/ops/users?${new URLSearchParams({ q: handle })}`
    : '/ops/users';
}

/** O1's say line when keys are paused, counted (review m5). */
export function pausedWords(count: number): string {
  return count === 1
    ? 'One key is paused for failed payments.'
    : `${count.toLocaleString('en')} keys are paused for failed payments.`;
}

/** The newest live key GitHub's report revoked that nobody has handled (board O1's alert slip). */
export function newestRevokedAlert<
  T extends {
    outcome: string;
    handledAt: string | null;
    key: { mode: string };
  },
>(alerts: readonly T[]): T | null {
  return (
    alerts.find(
      (a) => a.outcome === 'revoked' && !a.handledAt && a.key.mode === 'live',
    ) ?? null
  );
}

/**
 * Fix round 1 (board O3 'approve'): the Limits head when someone else's change waits for this
 * person: "Sam wants Free calls a minute at 120."
 */
export function waitingSay(w: {
  plan: DeveloperPlan;
  name: DeveloperLimitName;
  to: number;
  requestedBy: string;
}) {
  const to = w.to.toLocaleString('en');
  const limit = DEVELOPER_LIMIT_LABELS[w.name];
  return {
    text: `${w.requestedBy || 'Staff'} wants ${DEVELOPER_PLAN_LABELS[w.plan]} ${limit.charAt(0).toLowerCase()}${limit.slice(1)} at ${to}.`,
    highlight: to,
  };
}
