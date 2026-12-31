'use client';
import { useEffect, useState } from 'react';
import type { StoreName } from '@tipme/contracts';
import { readMyPro } from './pro-buy';
import { closingKeepsCharging } from './pro-store';

/**
 * What to say before an account closes while a phone's app store renews its Pro. Null while it is read
 * and when the read fails: a warning only, so closing never waits on it.
 */
export function useStoreCharging(phone?: StoreName): string | null {
  const [words, setWords] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void readMyPro().then((result) => {
      if (current && result.ok)
        setWords(closingKeepsCharging(result.data.store, phone));
    });
    return () => {
      current = false;
    };
  }, [phone]);
  return words;
}
