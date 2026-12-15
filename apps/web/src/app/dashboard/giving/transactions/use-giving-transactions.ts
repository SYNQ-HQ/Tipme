'use client';
import { useEffect, useId, useState, type FormEvent } from 'react';
import type {
  GiftRow,
  GivingBranchRow,
  GivingCategoryRow,
  GivingOrganisationDetail,
  GivingPage,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce, givingMay } from '@tipme/domain';
import { usePanel } from '@/components/dashboard/use-panel';
import { giftsCsvPath, giftsPath } from '@/lib/giving/dashboard-api';
import { lagosToday } from '@/lib/giving/dashboard-period';
import {
  listGivingBranches,
  listGivingCategories,
} from '@/lib/giving/setup-api';
import { apiDownload, apiFetch } from '@/lib/session-client';

const T = GIVING_COPY.dashboard.transactions;

export type Filters = {
  q: string;
  categoryId: string;
  branchId: string;
  status: string;
  from: string;
  to: string;
};
export const EMPTY: Filters = {
  q: '',
  categoryId: '',
  branchId: '',
  status: '',
  from: '',
  to: '',
};

/**
 * Transactions' reads and actions (spec §6.5), shared by today's page and the poster Transactions
 * (the Giving board's G3), moved out of transactions-view.tsx unchanged: the filters, the gifts read
 * and its later pages, the categories and branches to filter by, and the CSV download.
 */
export function useGivingTransactions(organisation: GivingOrganisationDetail) {
  const id = useId();
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [categories, setCategories] = useState<GivingCategoryRow[]>([]);
  const [branches, setBranches] = useState<GivingBranchRow[]>([]);
  const [download, setDownload] = useState('');
  const [more, setMore] = useState<{
    path: string;
    rows: GiftRow[];
    next: string | null;
  } | null>(null);
  const showBranches =
    branchesInForce(organisation) && organisation.role !== 'branch_admin';

  useEffect(() => {
    void (async () => {
      const found = await listGivingCategories(organisation.id);
      if (found.ok) setCategories(found.data);
      if (showBranches) {
        const open = await listGivingBranches(organisation.id);
        if (open.ok) setBranches(open.data);
      }
    })();
  }, [organisation.id, showBranches]);

  const path = giftsPath(organisation.id, applied);
  const { data, error, reload } = usePanel<GivingPage<GiftRow>>(path);
  const extra = more?.path === path ? more : null;
  const rows = data ? [...data.rows, ...(extra?.rows ?? [])] : null;
  const next = extra ? extra.next : (data?.next ?? null);
  const filtered = Object.values(applied).some(Boolean);

  // A later page that fails says so; the button stays, to try again.
  const [moreFailed, setMoreFailed] = useState(false);
  const showMore = async () => {
    if (!next) return;
    setMoreFailed(false);
    const result = await apiFetch<GivingPage<GiftRow>>(
      giftsPath(organisation.id, { ...applied, cursor: next }),
    );
    if (result.ok)
      setMore({
        path,
        rows: [...(extra?.rows ?? []), ...result.data.rows],
        next: result.data.next,
      });
    else setMoreFailed(true);
  };
  const apply = (event: FormEvent) => {
    event.preventDefault();
    setApplied(draft);
  };
  const clear = () => {
    setDraft(EMPTY);
    setApplied(EMPTY);
  };
  const field = (key: keyof Filters) => ({
    id: `${id}-${key}`,
    value: draft[key],
    onChange: (event: { target: { value: string } }) =>
      setDraft({ ...draft, [key]: event.target.value }),
  });
  const csv = async () => {
    setDownload(T.preparing);
    const result = await apiDownload(
      giftsCsvPath(organisation.id, applied),
      `tipme-giving-${lagosToday()}.csv`,
    );
    setDownload(result.ok ? T.downloaded : T.downloadFailed);
  };

  return {
    id,
    categories,
    branches,
    showBranches,
    /** Who may download the CSV (today's export permission). */
    mayExport: givingMay(organisation.role, 'export'),
    data,
    error,
    reload,
    rows,
    next,
    filtered,
    moreFailed,
    showMore,
    apply,
    clear,
    field,
    download,
    csv,
  };
}
