import { useCallback, useEffect, useState } from 'react';
import type {
  GiftRow,
  GivingBranchRow,
  GivingCategoryRow,
  GivingPage,
} from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { giftsCsvPath } from '@/lib/giving/dashboard-api';
import { lagosToday } from '@/lib/giving/dashboard-period';
import {
  listGivingBranches,
  listGivingCategories,
} from '@/lib/giving/setup-api';
import type { GiftFilters } from '@/lib/redesign-giving-gifts';
import { apiDownload, apiFetch } from '@/lib/session-client';

// Every gift, filtered and a page at a time: what both phones' lists read and ask.

export const NO_FILTERS: GiftFilters = {
  q: '',
  categoryId: '',
  branchId: '',
  status: '',
  from: '',
  to: '',
};

/** What there is to filter by. A list that doesn't load only leaves its choice out. */
export function useGiftLists(id: string, branches: boolean) {
  const [categories, setCategories] = useState<GivingCategoryRow[]>([]);
  const [places, setPlaces] = useState<GivingBranchRow[]>([]);
  useEffect(() => {
    void listGivingCategories(id).then(
      (found) => found.ok && setCategories(found.data),
    );
    if (branches)
      void listGivingBranches(id).then(
        (found) => found.ok && setPlaces(found.data),
      );
  }, [id, branches]);
  return { categories, branches: places };
}

/** The gifts at `path`, and those after them. Another path is another list: key it by its path. */
export function useGiftPages(path: string, after: (cursor: string) => string) {
  const [later, setLater] = useState<GivingPage<GiftRow> | null>(null);
  const {
    data,
    error,
    reload: readFirst,
  } = usePanel<GivingPage<GiftRow>>(path, {
    // Not once someone has read on: the first page moving would leave a gap before the next.
    resync: later === null,
  });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  /** From the newest again. */
  const reload = useCallback(async () => {
    await readFirst();
    setLater(null);
  }, [readFirst]);
  const next = later ? later.next : (data?.next ?? null);
  const showMore = async () => {
    if (!next || busy) return;
    setBusy(true);
    setFailed(false);
    const result = await apiFetch<GivingPage<GiftRow>>(after(next));
    if (result.ok)
      setLater((last) => ({
        rows: [...(last?.rows ?? []), ...result.data.rows],
        next: result.data.next,
      }));
    else setFailed(true);
    setBusy(false);
  };
  return {
    rows: data && [...data.rows, ...(later?.rows ?? [])],
    error,
    reload,
    /** There are more after these. */
    more: next !== null,
    showMore,
    busy,
    failed,
  };
}

/** The same gifts as a file. False when it couldn't be made. */
export const downloadGifts = async (
  id: string,
  filters: GiftFilters,
): Promise<boolean> =>
  (
    await apiDownload(
      giftsCsvPath(id, filters),
      `tipme-giving-${lagosToday()}.csv`,
    )
  ).ok;
