'use client';
import { useCallback, useEffect, useState } from 'react';
import type { MyReferrals } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';

export type ReferralsRead =
  | { kind: 'loading' }
  | { kind: 'off' }
  | { kind: 'failed' }
  | { kind: 'ready'; data: MyReferrals };

/**
 * The signed-in account's referrals, as today's page and the redesign both read them. The API
 * answers 404 while the `referrals` switch is off.
 */
export function useReferrals(): {
  read: ReferralsRead;
  load: () => Promise<void>;
} {
  const [read, setRead] = useState<ReferralsRead>({ kind: 'loading' });
  const show = useCallback(
    (result: Awaited<ReturnType<typeof apiFetch<MyReferrals>>>) =>
      setRead(
        result.ok
          ? { kind: 'ready', data: result.data }
          : result.status === 404
            ? { kind: 'off' }
            : { kind: 'failed' },
      ),
    [],
  );
  const load = useCallback(
    async () => show(await apiFetch<MyReferrals>('/v1/referrals/me')),
    [show],
  );
  useEffect(() => {
    void apiFetch<MyReferrals>('/v1/referrals/me').then(show);
  }, [show]);
  return { read, load };
}
