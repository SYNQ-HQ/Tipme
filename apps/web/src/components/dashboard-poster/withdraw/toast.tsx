'use client';
import { useEffect, useRef } from 'react';
import { AmountText } from '../hidden-amount';

/**
 * A short line at the bottom (COMPONENTS §15 toast): read out, gone after 2.4 s. `hideAmounts`: the
 * line names the person's own money (a withdrawal that landed), so its amounts follow Hide balance
 * (G2 round 2); a price stays as it is.
 */
export function PosterToast({
  text,
  onDone,
  hideAmounts = false,
}: {
  text: string;
  onDone: () => void;
  hideAmounts?: boolean;
}) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    const timer = window.setTimeout(() => done.current(), 2400);
    return () => window.clearTimeout(timer);
  }, [text]);
  return (
    <div className="dpw-toast" role="status">
      {hideAmounts ? <AmountText text={text} /> : text}
    </div>
  );
}
