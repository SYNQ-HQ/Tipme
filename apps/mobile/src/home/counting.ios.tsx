import { useEffect, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import { countUp } from '~/shell/tip-moment';
import { Money } from '~/ui/money';

const RISE_MS = 700;

/** An amount that counts up to what it has become. Down, or the first time it is read, it is simply there. */
export function CountingMoney({ minor }: { minor: string }) {
  const still = useReducedMotion();
  const [on, setOn] = useState(() => BigInt(minor));
  const [climb, setClimb] = useState({ minor, from: BigInt(minor) });
  if (climb.minor !== minor) {
    // Decided before anything is drawn, so the end is never seen before the count.
    const up = !still && BigInt(minor) > on;
    setClimb({ minor, from: up ? on : BigInt(minor) });
    if (!up) setOn(BigInt(minor));
  }
  useEffect(() => {
    const to = BigInt(climb.minor);
    if (climb.from < to) return countUp(climb.from, to, RISE_MS, setOn);
  }, [climb]);
  return <Money minor={on} />;
}
