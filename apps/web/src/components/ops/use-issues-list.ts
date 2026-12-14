'use client';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { LiveEventType, OpsIssue } from '@tipme/contracts';
import { opsFetch } from '@/lib/ops-staff-api';
import type { LiveRead } from '@/lib/live-refetch';
import {
  INITIAL_ISSUES_LIST,
  createFirstPageReads,
  issuesListReducer,
  type FirstPageMode,
} from '@/lib/issues-list';
import { ownTimerRuns } from '@/lib/own-timer';
import { useLiveEvents, useLiveStatus } from '@/components/live/live-provider';

// The issues inbox's reads, shared by today's page (app/ops/issues) and the poster one (plan
// 2026-12-14-ops-poster-now): the same first page, "Show more", live signals and 30 s refresh.

const ISSUES_CHANGED: readonly LiveEventType[] = ['ops.issues.changed'];
const NO_SIGNALS: readonly LiveEventType[] = [];

export type IssueFilters = { status: string; severity: string };

export const issuesQuery = (filters: IssueFilters, cursor?: string) => {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.severity) params.set('severity', filters.severity);
  if (cursor) params.set('cursor', cursor);
  return `/v1/ops/issues?${params.toString()}`;
};

/**
 * Everything that needs a person, newest first. With live updates, the first page reads again on
 * `ops.issues.changed`; without them (or while the stream is off), every 30 seconds while open.
 * `onRead` is also told of every first-page read that runs (the poster's per-kind counts read with it).
 */
export function useIssuesList(
  filters: IssueFilters,
  onRead?: (live?: LiveRead) => void,
) {
  // Every answer applies to the list as it is when it lands (src/lib/issues-list.ts): a first
  // page and a "Show more" in flight together never drop or mix each other's rows.
  const [list, dispatch] = useReducer(
    issuesListReducer<OpsIssue>,
    INITIAL_ISSUES_LIST,
  );
  const [now, setNow] = useState(0);
  const filtersNow = useRef(filters);
  const readNow = useRef(onRead);
  useEffect(() => {
    filtersNow.current = filters;
    readNow.current = onRead;
  });
  const [reads] = useState(createFirstPageReads);

  /**
   * The first page with the current filters. An older answer never replaces a newer one, and a
   * pending replace (filters, "New changes: show") is never downgraded by a later signal read.
   */
  const firstPage = useCallback(
    // `live`: the stream started this read (not the person), so it is not staff activity.
    async (mode: FirstPageMode, live?: LiveRead) => {
      readNow.current?.(live);
      const ticket = reads.start(mode);
      const result = await opsFetch<OpsIssue[]>(
        issuesQuery(filtersNow.current),
        live,
      );
      const apply = reads.land(ticket, result.ok);
      if (!apply) return;
      setNow(Date.now());
      if (!result.ok) dispatch({ type: 'firstFailed' });
      else dispatch({ type: 'first', rows: result.data, mode: apply });
    },
    [reads],
  );

  // A signal means something changed; with more pages showing it offers the change instead of
  // replacing rows under the reader (the base design's Tips-page rule).
  useLiveEvents(ISSUES_CHANGED, (live) => firstPage('signal', live), {
    resync: false,
  });
  // A resync (the ready, the fallback poll, the tab coming back) only says "check".
  useLiveEvents(NO_SIGNALS, (live) => firstPage('check', live));

  useEffect(() => {
    void firstPage('replace');
  }, [filters, firstPage]);

  // No stream covering the page (live updates off, or no EventSource): today's 30 s refresh.
  const status = useLiveStatus();
  const ownTimer = ownTimerRuns(status);
  useEffect(() => {
    if (!ownTimer) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void firstPage('replace');
    }, 30_000);
    return () => clearInterval(timer);
  }, [filters, firstPage, ownTimer]);

  const loadMore = async () => {
    const last = list.issues?.at(-1);
    if (!last) return;
    const generation = list.generation;
    const result = await opsFetch<OpsIssue[]>(issuesQuery(filters, last.id));
    // Dropped by the reducer if a newer first page replaced the list meanwhile, or if this row is
    // no longer last (a double-click already added the page).
    if (result.ok)
      dispatch({ type: 'more', rows: result.data, generation, after: last.id });
  };

  return { list, now, status, ownTimer, firstPage, loadMore };
}
