import { useState } from 'react';
import { useRecipient } from '@/components/account/recipient-context';
import { say } from '~/ui/toast';
import {
  FAILED,
  offeredBefore,
  offerNoMore,
  REFUSED,
  turnOn,
  useAlertsHere,
} from './alerts';

/** On Home once tips have come: offered once, and the phone itself is asked only if they press Turn on. */
export function useOffer() {
  const { handle } = useRecipient().profile;
  const { mine, may, busy } = useAlertsHere();
  const [gone, setGone] = useState(() => offeredBefore(handle));
  return {
    show: !gone && !!mine?.available && !mine.phone && !!may && may !== 'no',
    busy: busy === 'all',
    accept: () =>
      void turnOn().then((result) =>
        say(
          result === 'on'
            ? 'Notifications are on. Settings has the choices.'
            : result === 'refused'
              ? REFUSED
              : FAILED,
        ),
      ),
    notNow: () => {
      offerNoMore(handle);
      setGone(true);
    },
  };
}
