'use client';
import { useEffect, useState } from 'react';
import type { BusinessPro } from '@tipme/contracts';
import { loadBusinessPro } from '@/lib/business/pro-api';
import { useBusinessRevision } from '@/lib/business/use-business-live';

/**
 * The business's plan read, for the notices that name its price or its owner: `undefined` while it
 * loads, null when it failed (they then leave both out). Kept on a failed re-read.
 * Read again on each live change, and whenever `changes` does (this page's own removals).
 */
export function useBusinessProRead(
  businessId: string,
  changes = 0,
): BusinessPro | null | undefined {
  const [loaded, setLoaded] = useState<{
    id: string;
    pro: BusinessPro | null;
  } | null>(null);
  const revision = useBusinessRevision();
  useEffect(() => {
    let live = true;
    void loadBusinessPro(businessId).then((result) => {
      if (!live) return;
      setLoaded((shown) =>
        !result.ok && shown?.id === businessId
          ? shown
          : { id: businessId, pro: result.ok ? result.data : null },
      );
    });
    return () => {
      live = false;
    };
  }, [businessId, revision, changes]);
  return loaded?.id === businessId ? loaded.pro : undefined;
}
