'use client';
import { useEffect, useState } from 'react';
import { businessProPrice } from '@/lib/api-client';
import { loadBusinessRoles } from '@/lib/business/roles-api';

/**
 * Whether to offer "Add your business" on Home, and at what price: while TipMe for businesses
 * answers and the person manages none yet. Both prices are the API's; null until read or when it has
 * none.
 */
export function useBusinessOffer(): {
  show: boolean;
  priceMinor: string | null;
  oldMinor: string | null;
} {
  const [show, setShow] = useState(false);
  const [priceMinor, setPriceMinor] = useState<string | null>(null);
  const [oldMinor, setOldMinor] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void loadBusinessRoles().then((roles) => {
      if (current) setShow(Boolean(roles && roles.manages.length === 0));
    });
    void businessProPrice().then((result) => {
      if (current && result.ok) {
        setPriceMinor(result.data.amountMinor);
        setOldMinor(result.data.oldAmountMinor ?? null);
      }
    });
    return () => {
      current = false;
    };
  }, []);
  return { show, priceMinor, oldMinor };
}
