import { useCallback, useState } from 'react';
import { useGlobalSearchParams, useSegments } from 'expo-router';

/**
 * Which business is open (use-business-address.ts on the website). On an iPhone its pages stand in tabs and
 * sheets, and only the one that was opened by a link names it: what was last named stays until another is.
 */
export function useBusinessAddress() {
  const params = useGlobalSearchParams<{ business?: string }>();
  const segments = useSegments() as string[];
  // Another part of the app may name one too, for a reason of its own.
  const named =
    segments[1] === 'business' && typeof params.business === 'string'
      ? params.business
      : null;
  const [last, setLast] = useState(named);
  const [asked, choose] = useState(named);
  if (named && named !== last) {
    setLast(named);
    choose(named);
  }
  return {
    asked,
    plan: segments.at(-1) === 'plan',
    choose: useCallback((businessId: string) => choose(businessId), []),
  };
}
