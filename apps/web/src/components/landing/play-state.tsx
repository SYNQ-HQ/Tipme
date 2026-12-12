'use client';
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Cur } from '@/lib/landing/context';
import { CUR, CURRENCIES } from '@/lib/landing/money';
import { useTmContext } from '@/lib/landing/use-tm-context';

interface Play {
  cur: Cur;
  setCur: (c: Cur) => void;
}

const PlayContext = createContext<Play>({ cur: 'NGN', setCur: () => {} });

/** The currency the play section's examples are shown in. */
export const usePlayCurrency = () => useContext(PlayContext);

/**
 * Holds the chosen example currency for the fee calculator, the hold-to-tip button, the note
 * stack and the switch. It starts as naira (so the server and first client render agree) and
 * moves to the visitor's own currency right after mount.
 */
export function PlayState({ children }: { children: ReactNode }) {
  const [picked, setCur] = useState<Cur | null>(null);
  const local = useTmContext()?.local;
  const cur: Cur = picked ?? (local && local in CUR ? local : 'NGN');
  const value = useMemo(() => ({ cur, setCur }), [cur]);
  return <PlayContext.Provider value={value}>{children}</PlayContext.Provider>;
}

/** The four-symbol currency switch beside the play heading. */
export function CurrencySwitch() {
  const { cur, setCur } = usePlayCurrency();
  return (
    <div
      className="cur rr"
      role="group"
      aria-label="Currency for the examples below"
      id="curBtns"
    >
      {CURRENCIES.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={c}
          aria-pressed={cur === c}
          onClick={() => setCur(c)}
        >
          {CUR[c].s}
        </button>
      ))}
    </div>
  );
}
