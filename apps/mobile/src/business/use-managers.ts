import { useCallback, useEffect, useState } from 'react';
import type { ManagerRow } from '@tipme/contracts';
import { listManagers } from '@/lib/business/setup-api';
import { useBusinessLive } from '@/lib/business/use-business-live';

/** Who runs the business; undefined while it loads, null when it didn't. */
export function useManagers(businessId: string) {
  const [rows, setRows] = useState<ManagerRow[] | null | undefined>();
  const reload = useCallback(() => {
    void listManagers(businessId).then((result) =>
      setRows((shown) => (result.ok ? result.data : (shown ?? null))),
    );
  }, [businessId]);
  useEffect(reload, [reload]);
  useBusinessLive(reload);
  return { rows, reload };
}
