'use client';
import { useEffect, useReducer } from 'react';
import { whenReadyByPasses } from './ready-by-expiry';

/** Re-renders once when the shown "Ready to withdraw by" time passes; cleared on unmount. */
export function useReadyByExpiry(at: string | null | undefined): void {
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useEffect(() => whenReadyByPasses(at, rerender), [at]);
}
