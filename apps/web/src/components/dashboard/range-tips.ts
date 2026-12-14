'use client';
import { useEffect, useState } from 'react';
import type { MyTipRow } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import type { ListRead, ListTip } from '@/lib/poster-reports';

/** 50 a page (the API's most), 12 pages: 600 paid tips in a range before the read gives up. */
const PAGE = 50;
const MOST_PAGES = 12;

/**
 * What the paged paid-tip list says about a range: every paid tip from `range.start` to `range.end`
 * (ms), `{ state: 'read' }`. A failed page is `failed`; a range busier than the pages allow is
 * `partial` (never shown as if it were whole).
 */
export type RangeTips = NonNullable<ListRead>;

export async function loadPaidTipsIn(range: {
  start: number;
  end: number;
}): Promise<RangeTips> {
  const tips: ListTip[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MOST_PAGES; page += 1) {
    const result: Awaited<
      ReturnType<
        typeof apiFetch<{ items: MyTipRow[]; nextCursor: string | null }>
      >
    > = await apiFetch(
      `/v1/me/tips?status=paid&limit=${PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    if (!result.ok) return { state: 'failed' };
    let reachedOlder = false;
    for (const tip of result.data.items) {
      const at = new Date(tip.at).getTime();
      if (at < range.start) reachedOlder = true;
      else if (at < range.end)
        tips.push({ at: tip.at, netMinor: tip.netMinor });
    }
    cursor = result.data.nextCursor;
    if (reachedOlder || !cursor) return { state: 'read', tips };
  }
  return { state: 'partial' };
}

/** The range's paid tips, keyed by `key`: null while they load; a thrown error counts as failed. */
export function usePaidTipsIn(
  key: string,
  range: { start: number; end: number } | null,
): RangeTips | null {
  const [state, setState] = useState<{ key: string; read: RangeTips } | null>(
    null,
  );
  const start = range?.start ?? null;
  const end = range?.end ?? null;
  useEffect(() => {
    let current = true;
    const read: Promise<RangeTips> =
      start === null || end === null
        ? Promise.resolve({ state: 'failed' })
        : loadPaidTipsIn({ start, end });
    read
      .then((answer) => {
        if (current) setState({ key, read: answer });
      })
      .catch(() => {
        if (current) setState({ key, read: { state: 'failed' } });
      });
    return () => {
      current = false;
    };
  }, [key, start, end]);
  return state?.key === key ? state.read : null;
}
