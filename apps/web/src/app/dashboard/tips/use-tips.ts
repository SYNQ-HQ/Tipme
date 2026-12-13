'use client';
import { useEffect, useId, useState } from 'react';
import type { LiveEventType, MyTipRow, TipTotals } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel, type Panel } from '@/components/dashboard/use-panel';
import { useLiveEvents } from '@/components/live/live-provider';
import { canInsertInPlace } from '@/lib/live-merge';
import { apiDownload, apiFetch } from '@/lib/session-client';

// The Tips list's state, reads and requests, shared by today's Tips page and the poster Tips
// behind dashboard_poster (plan 2026-12-13-dashboard-tips-fidelity, Task 1). Moved out of
// tips-view.tsx as it was: this file is the only place that reads the list.

const TIPS_CHANGED: readonly LiveEventType[] = ['tips.changed'];
const NO_SIGNALS: readonly LiveEventType[] = [];

export type TipsFilter = 'all' | 'notes' | 'anonymous' | 'confirming';
// "With a note" asks only for paid tips: a note's words reach the recipient with a paid tip.
const filterQuery: Record<TipsFilter, string> = {
  all: 'status=all',
  notes: 'status=paid&note=with',
  anonymous: 'status=all&who=anonymous',
  confirming: 'status=confirming',
};
type Page = { items: MyTipRow[]; nextCursor: string | null };

export interface TipsModel {
  id: string;
  canSearch: boolean;
  filter: TipsFilter;
  /** Also reloads the totals, as today. */
  setFilter(f: TipsFilter): void;
  query: string;
  setQuery(q: string): void;
  searched: string;
  items: MyTipRow[] | null;
  next: string | null;
  showMore(): Promise<void>;
  error: 'load' | 'refresh' | null;
  reload(): Promise<void>;
  totals: Panel<TipTotals>;
  newTips: boolean;
  inPlace: boolean;
  showNewTips(): void;
  download: string;
  downloadCsv(): Promise<void>;
  now: number;
}

/** `limit` is the page size; today's page leaves it out (the API's 20), the poster asks for 33. */
export function useTips(options: { limit?: number } = {}): TipsModel {
  const { limit } = options;
  const id = useId();
  // An API older than PR-013 ignores the search and would list every tip as a "match".
  const { profile } = useRecipient();
  const canSearch = 'avatarPath' in profile;
  const [filter, setFilterState] = useState<TipsFilter>('all');
  const [query, setQuery] = useState('');
  // What was actually searched: typing pauses for a moment before the list is asked again.
  const [searched, setSearched] = useState('');
  const [download, setDownload] = useState('');
  // Later pages, kept with the list they belong to so a new search drops them.
  const [more, setMore] = useState<{
    path: string;
    items: MyTipRow[];
    next: string | null;
  } | null>(null);
  const [now] = useState(() => Date.now());

  // Typing waits for a pause.
  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const listPath = (cursor?: string) =>
    `/v1/me/tips?${filterQuery[filter]}${limit ? `&limit=${limit}` : ''}${searched ? `&q=${encodeURIComponent(searched)}` : ''}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
  const path = listPath();
  const extra = more?.path === path ? more : null;
  // Only the first page refreshes in place. Someone searching or further down the list gets a
  // "New tips: show" button instead of rows inserted under them.
  const inPlace = canInsertInPlace({ searched, extraPages: extra ? 1 : 0 });
  // One loader: data, error and reload(). A failed refresh keeps the rows already shown.
  const { data, error, reload } = usePanel<Page>(path, {
    live: inPlace ? TIPS_CHANGED : NO_SIGNALS,
    resync: inPlace,
  });
  // What was received in all, from the API. Hidden until it is known; a failed refresh keeps it.
  // A new paid tip changes it, wherever the reader is in the list.
  const totals = usePanel<TipTotals>('/v1/me/tip-totals', {
    live: TIPS_CHANGED,
  });
  const [newTips, setNewTips] = useState(false);
  useLiveEvents(
    inPlace ? NO_SIGNALS : TIPS_CHANGED,
    async () => setNewTips(true),
    { resync: false },
  );
  const showNewTips = () => {
    setNewTips(false);
    setMore(null);
    setQuery('');
    setSearched('');
    // Clearing a search changes the path, and the panel reads the new one itself; only a deeper
    // list of the same path needs asking again (a read of the old path would be thrown away).
    if (!searched) void reload();
  };
  const items = data ? [...data.items, ...(extra?.items ?? [])] : null;
  const next = extra ? extra.next : (data?.nextCursor ?? null);

  const showMore = async () => {
    if (!next) return;
    const result = await apiFetch<Page>(listPath(next));
    if (result.ok)
      setMore({
        path,
        items: [...(extra?.items ?? []), ...result.data.items],
        next: result.data.nextCursor,
      });
  };

  const setFilter = (f: TipsFilter) => {
    setFilterState(f);
    // New tips may have arrived since the header was read.
    void totals.reload();
  };

  const downloadCsv = async () => {
    setDownload('Preparing your file…');
    const day = new Date().toISOString().slice(0, 10);
    const result = await apiDownload(
      '/v1/me/exports/tips.csv',
      `tipme-tips-${day}.csv`,
    );
    setDownload(
      result.ok
        ? 'Downloaded. It has the date, supporter name, amounts, status and the last 6 characters of each reference. Messages stay private.'
        : 'We couldn’t prepare the file. Please try again.',
    );
  };

  return {
    id,
    canSearch,
    filter,
    setFilter,
    query,
    setQuery,
    searched,
    items,
    next,
    showMore,
    error,
    reload,
    totals,
    newTips,
    inPlace,
    showNewTips,
    download,
    downloadCsv,
    now,
  };
}
