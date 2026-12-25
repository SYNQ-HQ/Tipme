'use client';
import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from '@/components/dashboard-poster/effects';
import { Money } from './parts';
import { countUp } from './tip-moment';

const RISE_MS = 700;

/**
 * The balance, counting up by what just came once the tip's moment closes. Only the drawing moves:
 * it ends on the figure Home has read, and a new key starts it again.
 */
export function RisingMoney({
  minor,
  by,
}: {
  minor: string | bigint;
  /** In kobo; zero stands still. */
  by: bigint;
}) {
  const [on, setOn] = useState<bigint | null>(null);
  const end = useRef(BigInt(minor));
  useEffect(() => {
    end.current = BigInt(minor);
  });
  useEffect(() => {
    const to = end.current;
    if (by <= BigInt(0) || by > to || reducedMotion()) return;
    return countUp(to - by, to, RISE_MS, (now) =>
      setOn(now === to ? null : now),
    );
  }, [by]);
  return <Money minor={on ?? minor} />;
}
