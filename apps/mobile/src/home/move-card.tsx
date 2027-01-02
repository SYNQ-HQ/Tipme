import { useCallback, useEffect, useState } from 'react';
import type { CollectMoveView } from '@tipme/contracts';
import {
  COLLECTING,
  MOVE_PUT_AWAY,
  moveOffer,
  type MoveOffer,
} from '@/lib/collect-move';
import { apiFetch } from '@/lib/session-client';
import { AskCard } from './ask-card';

/** The offer to move to You collect, read only for someone who isn't on it. */
export function useCollectMove(older: boolean) {
  const [read, setRead] = useState<CollectMoveView | null>(null);
  const [putAway, setPutAway] = useState(() =>
    localStorage.getItem(MOVE_PUT_AWAY),
  );
  // A read that fails offers nothing: the email has the same link.
  const reload = useCallback(
    () =>
      older
        ? apiFetch<CollectMoveView>('/v1/me/collect/move').then((result) => {
            if (result.ok) setRead(result.data);
          })
        : Promise.resolve(),
    [older],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  const move = older ? read : null;
  return {
    move,
    offer: moveOffer(move, putAway),
    notNow: (id: string) => {
      setPutAway(id);
      localStorage.setItem(MOVE_PUT_AWAY, id);
    },
    reload,
  };
}

/** Home's one quiet card about the move (the board, batch 51). */
export const MoveCard = ({
  offer,
  onNotNow,
}: {
  offer: MoveOffer;
  onNotNow: (id: string) => void;
}) => (
  <AskCard
    testID="move-offer"
    icon="page"
    title={offer.title}
    body={offer.body}
    yes={{ label: 'See how', href: COLLECTING }}
    onNotNow={() => onNotNow(offer.id)}
  />
);
