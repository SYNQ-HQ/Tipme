import { useCallback } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { partOf } from '@/lib/redesign-business';

/**
 * What the Business page's address asks for (use-business-address.ts on the website): a business
 * (`?business=`), and its plan, which is a screen of its own here (`part=plan`). Each open screen keeps
 * its own address, so going back never moves the one behind to another business.
 */
export function useBusinessAddress() {
  const { business, part } = useLocalSearchParams<{
    business?: string;
    part?: string;
  }>();
  const { setParams } = useRouter();
  const choose = useCallback(
    (businessId: string) => setParams({ business: businessId }),
    [setParams],
  );
  return {
    asked: business || null,
    plan: partOf(part ?? '') === 'plan',
    choose,
  };
}
