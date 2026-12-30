import { useEffect, useRef, useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useGivingRoute } from '@/app/dashboard/giving/sections/use-giving-route';
import { refreshDirectAccount } from '@/lib/giving/giving-route-api';
import { routeTold } from '@/lib/redesign-giving-details';
import { whyNot } from '@/lib/redesign-giving-start';

/** How gifts reach the organisation, and the next step of an account of its own. */
export function useReach(organisation: GivingOrganisationDetail) {
  const { view, line, busy, retry, act } = useGivingRoute(organisation);
  /** Asked again, and nothing had changed. */
  const [same, setSame] = useState(false);
  // Back from our payment partner's page: the server asks them how it stands, then it is read again.
  const { id } = organisation;
  const again = useRef(retry);
  useEffect(() => {
    again.current = retry;
  });
  useEffect(() => {
    const back = () =>
      void refreshDirectAccount(id).then(() => again.current());
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [id]);
  const told = view ? routeTold(view, organisation.role) : null;
  const forget = () => setSame(false);
  return {
    view,
    told,
    problem: line.tone === 'error' && line.text ? whyNot(line.text) : null,
    busy,
    retry,
    same,
    forget,
    check: async () => {
      forget();
      const now = await act('check_again');
      setSame(now?.directAccount?.state === view?.directAccount?.state);
    },
    go: () => {
      forget();
      if (told?.go) void act(told.go.action);
    },
  };
}
