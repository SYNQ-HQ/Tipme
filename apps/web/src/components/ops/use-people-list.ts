'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type { OpsPeoplePage, OpsPersonEmail } from '@tipme/contracts';
import { refusalWords } from '@/lib/ops-answers';
import { can, useOpsAccess } from '@/lib/ops-client';
import {
  filtersOn,
  PEOPLE_DEFAULTS,
  PEOPLE_VIEW_KEY,
  peopleSearch,
  readPeopleQuery,
  withChange,
  type PeopleQuery,
} from '@/lib/ops-people-view';
import { opsFetch } from '@/lib/ops-staff-api';

// People's logic (owner's ask, 14 Nov 2026; OpsUsers board), lifted unchanged out of
// app/ops/users/page.tsx so today's page and the poster (plan 2026-12-14-ops-poster-people) share
// one path: the permission, the address-held query, the read and its audit record, the reveal.

/** From here the table, the inline filters and the numbered pager; below it, the phone layout. */
const WIDE = '(min-width: 48rem)';
export type View = 'list' | 'grid';

export function useWide(): boolean {
  const [wide, setWide] = useState(
    () => typeof window === 'undefined' || matchMedia(WIDE).matches,
  );
  useEffect(() => {
    const query = matchMedia(WIDE);
    const change = () => setWide(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return wide;
}

/** List or Grid, remembered for this person in this browser (storage may be blocked). */
export function useView(): [View, (view: View) => void] {
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(PEOPLE_VIEW_KEY) === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const choose = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(PEOPLE_VIEW_KEY, next);
    } catch {
      // Blocked storage: the choice lasts for this visit only.
    }
  };
  return [view, choose];
}

/** A private.view reveal of one person's email, with the reason (audited by the API). */
export async function revealPersonEmail(
  personId: string,
  reason: string,
): Promise<{ email: string | null } | { refused: string }> {
  const result = await opsFetch<OpsPersonEmail>(
    `/v1/ops/users/${encodeURIComponent(personId)}/reveal`,
    { method: 'POST', body: { reason } },
  );
  if (!result.ok) return { refused: refusalWords(result) };
  return { email: result.data.email };
}

export function usePeopleList() {
  const access = useOpsAccess();
  const allowed = can(access, 'search.view');
  const money = can(access, 'private.view');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const state = readPeopleQuery(params, { privateView: money });
  const search = peopleSearch(state);

  const [result, setResult] = useState<{
    search: string;
    data: OpsPeoplePage;
  } | null>(null);
  const [failedSearch, setFailedSearch] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [revealed, setRevealed] = useState<Record<string, string | null>>({});
  // The open reveal form belongs to the page it was opened on; another page has none open.
  const [revealingOn, setRevealingOn] = useState<{
    search: string;
    id: string;
  } | null>(null);
  const revealing = revealingOn?.search === search ? revealingOn.id : null;
  const setRevealing = (personId: string | null) =>
    setRevealingOn(personId ? { search, id: personId } : null);
  const [now] = useState(() => Date.now());

  const hrefOf = useCallback(
    (next: PeopleQuery) => {
      const text = peopleSearch(next);
      return text ? `${pathname}?${text}` : pathname;
    },
    [pathname],
  );
  const go = useCallback(
    (next: PeopleQuery, how: 'push' | 'replace' = 'push') =>
      router[how](hrefOf(next), { scroll: false }),
    [router, hrefOf],
  );

  useEffect(() => {
    if (!allowed) return;
    let current = true;
    void opsFetch<OpsPeoplePage>(
      `/v1/ops/users${search ? `?${search}` : ''}`,
    ).then((answer) => {
      if (!current) return;
      if (answer.ok) {
        setResult({ search, data: answer.data });
        setFailedSearch(null);
      } else setFailedSearch(search);
    });
    return () => {
      current = false;
    };
  }, [allowed, search, attempt]);

  // A shared link past the end: the server served the last page, and the address says so too.
  const served = result?.search === search ? result.data : null;
  useEffect(() => {
    if (served && served.page !== state.page)
      go({ ...state, page: served.page }, 'replace');
  }, [served, state, go]);

  // The search box: typed text goes to the address after a pause (replacing, not stacking history).
  const [text, setText] = useState(state.q);
  // Back, Clear filters or a shared link change the search: the box follows (during render, as
  // React advises for state that tracks a prop).
  const [shownQ, setShownQ] = useState(state.q);
  if (shownQ !== state.q) {
    setShownQ(state.q);
    // What was typed stays as typed (a trailing space mid-name) when the address only caught up.
    if (state.q.trim() !== text.trim()) setText(state.q);
  }
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current || text.trim() === state.q.trim()) return;
    const timer = setTimeout(
      () => go(withChange(state, { q: text }), 'replace'),
      300,
    );
    return () => clearTimeout(timer);
  }, [text, state, go]);
  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() !== state.q.trim()) go(withChange(state, { q: text }));
  };
  const type = (next: string) => {
    typed.current = true;
    setText(next);
  };

  const change = (patch: Partial<PeopleQuery>) => go(withChange(state, patch));
  const clearAll = () => {
    setText('');
    go(PEOPLE_DEFAULTS);
  };
  const filtered = filtersOn(state) > 0 || state.q.trim() !== '';
  const shown = served ?? (result ? result.data : null);
  const loading = result?.search !== search && failedSearch !== search;
  const failed = failedSearch === search;
  const reveal = {
    now,
    revealed,
    revealing,
    canReveal: money,
    start: setRevealing,
    finish: (personId: string, email: string | null) => {
      setRevealed((before) => ({ ...before, [personId]: email }));
      setRevealing(null);
    },
    cancel: () => setRevealing(null),
  };

  return {
    allowed,
    money,
    state,
    text,
    type,
    submitSearch,
    change,
    clearAll,
    filtered,
    shown,
    loading,
    failed,
    retry: () => setAttempt((n) => n + 1),
    reveal,
    hrefOf,
    go,
  };
}

export type PeopleReveal = ReturnType<typeof usePeopleList>['reveal'];
