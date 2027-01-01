'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { CollectMoveView } from '@tipme/contracts';
import {
  COLLECTING,
  MOVE_FINISHED,
  MOVE_PUT_AWAY,
  moveOffer,
  type MoveOffer,
} from '@/lib/collect-move';
import { apiFetch } from '@/lib/session-client';

const kept = (storage: () => Storage, key: string): string | null => {
  try {
    return storage().getItem(key);
  } catch {
    // Private browsing can refuse it: then nothing was kept.
    return null;
  }
};

/** Whether the move was finished in this visit (collecting.tsx). Home is drawn only in the browser. */
export const moveFinished = () =>
  kept(() => sessionStorage, MOVE_FINISHED) !== null;

/** The offer to move, read once a visit, and only for someone who isn't on You collect. */
export function useCollectMove(older: boolean) {
  const [move, setMove] = useState<CollectMoveView | null>(null);
  const [putAway, setPutAway] = useState(() =>
    kept(() => localStorage, MOVE_PUT_AWAY),
  );
  useEffect(() => {
    if (!older) return;
    let current = true;
    // A read that fails offers nothing: the email has the same link.
    void apiFetch<CollectMoveView>('/v1/me/collect/move').then((result) => {
      if (current && result.ok) setMove(result.data);
    });
    return () => {
      current = false;
    };
  }, [older]);
  const view = older ? move : null;
  return {
    move: view,
    offer: moveOffer(view, putAway),
    notNow: (id: string) => {
      setPutAway(id);
      try {
        localStorage.setItem(MOVE_PUT_AWAY, id);
      } catch {
        // Put away until the page is opened again.
      }
    },
  };
}

/** Home's one quiet card about the move (board batch 50, approved 1 Jan 2027). */
export function MoveCard({
  offer,
  onNotNow,
}: {
  offer: MoveOffer;
  onNotNow: (id: string) => void;
}) {
  const card = useRef<HTMLElement>(null);
  return (
    <section
      className="dr-card dr-sug"
      aria-labelledby="dr-move-offer"
      data-testid="move-offer"
      ref={card}
    >
      <h2 id="dr-move-offer">{offer.title}</h2>
      <p className="dr-small">{offer.body}</p>
      <div className="dr-acts">
        <Link className="dr-btn dr-btn--white dr-btn--small" href={COLLECTING}>
          See how
        </Link>
        <button
          type="button"
          className="dr-btn dr-btn--small"
          onClick={() => {
            // The button goes with the card: focus moves on to what comes after it.
            card.current?.parentElement
              ?.querySelector<HTMLElement>(
                '.dr-sug ~ :is(section, .dr-grid) :is(a, button)',
              )
              ?.focus({ preventScroll: true });
            onNotNow(offer.id);
          }}
        >
          Not now
        </button>
      </div>
    </section>
  );
}
