import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useGivingPlan } from '@/app/dashboard/giving/sections/use-plan';
import { paidUntil } from '@/lib/giving/pro-plan';
import { landed } from '@/lib/redesign-giving-running';
import { buzz } from '~/ui/press';
import { say } from '~/ui/toast';
import { useVisits } from './page';

/**
 * The plan as its page follows it: read again on the way back, and a payment made on the website waited for
 * until it lands, or closes without.
 */
export function usePlanPage(
  organisation: GivingOrganisationDetail,
  onChange: (next: GivingOrganisationDetail) => void,
) {
  const model = useGivingPlan(organisation, onChange, { keep: true });
  const { state, view, read, busy } = model;
  const visits = useVisits(() => void read());
  const waiting = view?.kind === 'confirming';

  /** What was paid for when a payment was first waited for, and whether it still is. */
  const [since, setSince] = useState<{
    until: string | null;
    open: boolean;
  } | null>(null);
  if (state && waiting && !since?.open)
    setSince({ until: paidUntil(state), open: true });
  if (state && !waiting && since?.open) setSince({ ...since, open: false });
  const unconfirmed =
    !waiting && since !== null && state != null && !landed(since.until, state);

  // A payment is made on another page, often in a bank's app: look again on the way back, so a month
  // already paid for isn't offered again. Not while one is being opened: it would be taken for a payment
  // waited for.
  useEffect(() => {
    if (busy) return;
    const watch = AppState.addEventListener('change', (now) => {
      if (now === 'active') void read();
    });
    return () => watch.remove();
  }, [busy, read]);
  const waited = useRef(false);
  useEffect(() => {
    if (!view) return;
    if (waited.current && !waiting && !unconfirmed) {
      buzz.done();
      say('Giving Pro is on');
    }
    waited.current = waiting;
  }, [view, waiting, unconfirmed]);

  return { model, visits, waiting, unconfirmed };
}
