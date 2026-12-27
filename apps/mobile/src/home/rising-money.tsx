import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import { countUp } from '~/shell/tip-moment';
import { Money } from '~/ui/money';

const RISE_MS = 700;

/**
 * The balance, counting up by what just came once the tip's moment closes. Only the drawing moves: it ends
 * on the figure Home has read, and a new key starts it again.
 */
export function RisingMoney({
  minor,
  by,
}: {
  minor: string | bigint;
  by: bigint;
}) {
  const still = useReducedMotion();
  const [on, setOn] = useState<bigint | null>(null);
  const end = useRef(BigInt(minor));
  useEffect(() => {
    end.current = BigInt(minor);
  });
  useEffect(() => {
    const to = end.current;
    if (by <= 0n || by > to || still) return;
    return countUp(to - by, to, RISE_MS, (now) =>
      setOn(now === to ? null : now),
    );
  }, [by, still]);
  return <Money minor={on ?? minor} />;
}
