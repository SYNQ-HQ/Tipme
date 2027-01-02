import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type { OpsTransactionKind, OpsTransactionsPage } from '@tipme/contracts';
import { can, useOpsAccess } from '@/lib/ops-client';
import { opsFetch } from '@/lib/ops-staff-api';
import {
  readTxQuery,
  txApi,
  txFiltered,
  txSearch,
  withTab,
  withTxChange,
  type TxFilter,
  type TxQuery,
} from '@/lib/ops-transactions-view';

/**
 * Transactions' logic (board batch 54), as People's (use-people-list.ts): what is shown is held in
 * the address, so Back, a reload and a shared link all show the same list.
 */
export function useTransactionsList() {
  const allowed = can(useOpsAccess(), 'search.view');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const state = readTxQuery(params);
  const search = txApi(state);

  const [result, setResult] = useState<{
    search: string;
    data: OpsTransactionsPage;
    /** When it was read: what "this year" is, for its times. */
    at: number;
  } | null>(null);
  const [failedSearch, setFailedSearch] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const hrefOf = useCallback(
    (next: TxQuery) => {
      const text = txSearch(next);
      return text ? `${pathname}?${text}` : pathname;
    },
    [pathname],
  );
  const go = useCallback(
    (next: TxQuery, how: 'push' | 'replace' = 'push') =>
      router[how](hrefOf(next), { scroll: false }),
    [router, hrefOf],
  );

  useEffect(() => {
    if (!allowed) return;
    let current = true;
    void opsFetch<OpsTransactionsPage>(`/v1/ops/transactions?${search}`).then(
      (answer) => {
        if (!current) return;
        if (answer.ok) {
          setResult({ search, data: answer.data, at: Date.now() });
          setFailedSearch(null);
        } else setFailedSearch(search);
      },
    );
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
      () => go(withTxChange(state, { q: text }), 'replace'),
      300,
    );
    return () => clearTimeout(timer);
  }, [text, state, go]);

  // The list before this one stays while the next loads, but only under its own columns.
  const before = result?.data.kind === state.kind ? result.data : null;
  return {
    allowed,
    state,
    text,
    type: (next: string) => {
      typed.current = true;
      setText(next);
    },
    submitSearch: (event: FormEvent) => {
      event.preventDefault();
      if (text.trim() !== state.q.trim()) go(withTxChange(state, { q: text }));
    },
    change: (patch: Partial<TxQuery>) => go(withTxChange(state, patch)),
    filter: (key: TxFilter['key'], value: string) => {
      const filters = { ...state.filters };
      if (value) filters[key] = value;
      else delete filters[key];
      go(withTxChange(state, { filters }));
    },
    tab: (kind: OpsTransactionKind) => go(withTab(state, kind)),
    clearAll: () => {
      setText('');
      go({
        ...withTab(state, state.kind),
        q: '',
        from: '',
        to: '',
      });
    },
    filtered: txFiltered(state),
    shown: served ?? before,
    now: result?.at ?? 0,
    loading: result?.search !== search && failedSearch !== search,
    failed: failedSearch === search,
    retry: () => {
      setFailedSearch(null);
      setAttempt((n) => n + 1);
    },
    hrefOf,
    go,
  };
}
