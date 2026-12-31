'use client';
import { useEffect, useId, useRef, useState } from 'react';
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

export type TipsFilter =
  'all' | 'notes' | 'anonymous' | 'abroad' | 'confirming';
// "With a note" asks only for paid tips: a note's words reach the recipient with a paid tip.
const filterQuery: Record<TipsFilter, string> = {
  all: 'status=all',
  notes: 'status=paid&note=with',
  anonymous: 'status=all&who=anonymous',
  abroad: 'status=all&from=abroad',
  confirming: 'status=confirming',
};
export type Page = { items: MyTipRow[]; nextCursor: string | null };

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
  /** Reads again every page on screen (after a hide or report), not only the first. */
  refreshAll(): Promise<void>;
  /** A note was hidden or reported: it leaves every row on screen at once. */
  dropNote(tipId: string): void;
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
    /** How many later pages are in `items`, so a refresh reads as many again. */
    pages: number;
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
  // Tips whose note was hidden or reported on this page: their note is gone from every row at once,
  // before any re-read answers (a failed re-read must not leave it showing).
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const dropNote = (tipId: string) =>
    setGone((prev) => new Set(prev).add(tipId));
  // Rows once each (a tip arriving between two page reads may sit on both), minus gone notes.
  const items = data
    ? withoutNotes(dedupe([...data.items, ...(extra?.items ?? [])]), gone)
    : null;
  const next = extra ? extra.next : (data?.nextCursor ?? null);

  // The newest of showMore and refreshAll, and the list they were asked about: an older answer
  // never replaces a newer filter, search or "Load more".
  const stamp = useRef(0);
  const pathNow = useRef(path);
  useEffect(() => {
    pathNow.current = path;
  }, [path]);

  const showMore = async () => {
    if (!next) return;
    const asked = next;
    const result = await apiFetch<Page>(listPath(asked));
    if (!result.ok || pathNow.current !== path) return;
    // Counts as the newest read: a refreshAll that started before this answer must not replace the
    // rows with its older chain, which would drop the page just loaded.
    stamp.current += 1;
    setMore((prev) => {
      const base = prev?.path === path ? prev : null;
      // The list moved while this was reading (a refresh made it deeper or shorter): leave it.
      if ((base ? base.next : (data?.nextCursor ?? null)) !== asked)
        return prev;
      return {
        path,
        items: [...(base?.items ?? []), ...result.data.items],
        next: result.data.nextCursor,
        pages: (base?.pages ?? 0) + 1,
      };
    });
  };

  // Reads every page on screen again, not only the first: after a note is hidden or reported the
  // rows of "Load more" pages must lose it too. The pages come from ONE cursor chain that starts at
  // the first page, so no row is skipped at a seam between two reads taken at different moments
  // (the chain's first page is also kept in `more`; the list shows each tip once). A page that
  // fails to read leaves the old ones.
  const refreshAll = async () => {
    const loaded = extra?.pages ?? 0;
    const mine = ++stamp.current;
    const reading = reload();
    if (loaded > 0) {
      const first = await apiFetch<Page>(listPath());
      if (first.ok) {
        let rows: MyTipRow[] = first.data.items;
        let cursor = first.data.nextCursor;
        let pages = 0;
        let complete = true;
        for (; pages < loaded && cursor; pages += 1) {
          const result = await apiFetch<Page>(listPath(cursor));
          if (!result.ok) {
            complete = false;
            break;
          }
          rows = [...rows, ...result.data.items];
          cursor = result.data.nextCursor;
        }
        if (complete && mine === stamp.current && pathNow.current === path)
          setMore({ path, items: rows, next: cursor, pages });
      }
    }
    await reading;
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
    refreshAll,
    dropNote,
    totals,
    newTips,
    inPlace,
    showNewTips,
    download,
    downloadCsv,
    now,
  };
}

/**
 * The notes on the tape: the All list's first page, read on its own so the tape stays put while the
 * list below is filtered or searched (the reference builds it once from every tip). It is read
 * again on new tips and by `reload()` after a note is hidden or reported, so a hidden note leaves it.
 */
export function useTipsTape(
  limit: number,
): Panel<Page> & { dropNote(tipId: string): void } {
  const panel = usePanel<Page>(
    `/v1/me/tips?${filterQuery.all}&limit=${limit}`,
    { live: TIPS_CHANGED },
  );
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  return {
    ...panel,
    data: panel.data
      ? { ...panel.data, items: withoutNotes(panel.data.items, gone) }
      : null,
    dropNote: (tipId) => setGone((prev) => new Set(prev).add(tipId)),
  };
}

const dedupe = (rows: MyTipRow[]) => {
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.tipId) && seen.add(r.tipId));
};

/** The rows with the note taken off those whose id is in `gone`. */
const withoutNotes = (rows: MyTipRow[], gone: ReadonlySet<string>) =>
  gone.size === 0
    ? rows
    : rows.map((r) =>
        gone.has(r.tipId) ? { ...r, note: null, hasMessage: false } : r,
      );
