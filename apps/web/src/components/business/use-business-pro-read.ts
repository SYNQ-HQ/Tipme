'use client';
import { useEffect, useState } from 'react';
import type { BusinessPro } from '@tipme/contracts';
import { loadBusinessPro } from '@/lib/business/pro-api';
import { useBusinessRevision } from '@/lib/business/use-business-live';

/**
 * The business's plan read, for the notices that name its price or its owner: `undefined` while it
 * loads, null when it failed (they then leave both out). Kept on a failed live re-read.
 */
export function useBusinessProRead(
  businessId: string,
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
  }, [businessId, revision]);
  return loaded?.id === businessId ? loaded.pro : undefined;
}
