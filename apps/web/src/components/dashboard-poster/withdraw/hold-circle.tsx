'use client';
import { useRef, useState } from 'react';
import { formatNaira } from '@/lib/demo-amount';
import {
  CIRCLE_DELAY_MS,
  CIRCLE_MS,
  circleAmount,
} from '@/lib/poster-withdraw';
import { buzz, shake } from '../effects';
import { useFillHold } from './use-fill-hold';
import { ghostHold, hintDone, useHint, useHintWatch } from '../hints';

const HINT_START = 'Hold to fill it up. Let go at the amount you want.';
const HINT_MORE = 'Keep holding for more.';
const HINT_FULL =
  'That’s everything. Tap the circle to send it, or hold again to change.';
const hintChosen = (minor: bigint) =>
  `${formatNaira(minor)}. Tap the circle to send it, or hold again to change.`;

const CIRCLE_LABEL =
  'Press and hold to choose how much to withdraw. Let go at the amount you want.';

const TEN_THOUSAND = BigInt(1_000_000);

/**
 * The hold circle (COMPONENTS §10, reference .hcirc and wireCircle): hold to fill an amount in
 * ₦500 steps, let go at the amount you want; full is everything. A tap with an amount sends it on
 * to the same checks as Continue; a tap with none asks to hold.
 */
export function HoldCircle({
  withdrawable,
  chosen,
  disabled,
  reason = null,
  onAmount,
  onSend,
}: {
  withdrawable: bigint;
  chosen: bigint | null;
  disabled: boolean;
  /** Why it waits (offline), read with its label and shown on hover. */
  reason?: string | null;
  onAmount(minor: bigint): void;
  onSend(): void;
}) {
  const [label, setLabel] = useState('Hold');
  const [hint, setHint] = useState(HINT_START);
  // The amount last shown while filling (-1: none yet this hold).
  const last = useRef(BigInt(-1));
  const zero = BigInt(0);
  const { ref, handlers, state } = useFillHold({
    enabled: !disabled,
    ms: CIRCLE_MS,
    delayMs: CIRCLE_DELAY_MS,
    onProgress: (p) => {
      if (label !== 'Let go' && p < 1) {
        setLabel('Let go');
        setHint(HINT_MORE);
      }
      const v = circleAmount(p, withdrawable);
      if (v !== last.current) {
        if (
          last.current >= zero &&
          v / TEN_THOUSAND !== last.current / TEN_THOUSAND
        )
          buzz(5);
        last.current = v;
        onAmount(v);
      }
      if (p >= 1) {
        buzz([14, 40, 22]);
        last.current = BigInt(-1);
        setLabel('All of it');
        setHint(HINT_FULL);
      }
    },
    onRelease: (p) => {
      last.current = BigInt(-1);
      // H7's move: a hold that filled some way.
      if (p > 0) hintDone('H7');
      if (p >= 1) return;
      const v = circleAmount(p, withdrawable);
      if (v > zero) {
        setLabel('Send');
        setHint(hintChosen(v));
      } else {
        ref.current?.style.setProperty('--h', '0');
        setLabel('Hold');
        setHint(HINT_START);
        onAmount(zero);
      }
    },
    onTap: () => {
      if (chosen !== null && chosen > zero) {
        onSend();
        return;
      }
      setHint(HINT_START);
      if (ref.current) shake(ref.current);
    },
  });

  // H7 (hints board): no words, the line under it says it; the ring fills to 15% and drains once.
  const h7 = useHint('H7', !disabled);
  useHintWatch(ref, 'H7', h7, {
    nudge: () => {
      if (state !== 'idle') return false;
      ghostHold(ref.current, 0.15, 1300);
    },
  });

  return (
    <div className="dpw-hcwrap">
      <button
        ref={ref}
        type="button"
        className="dpw-hcirc"
        data-state={state}
        aria-label={reason ? `${CIRCLE_LABEL} ${reason}.` : CIRCLE_LABEL}
        aria-disabled={disabled || undefined}
        title={reason ?? undefined}
        {...handlers}
      >
        <span>{label}</span>
      </button>
      <p className="dpw-hchint" aria-live="polite">
        {hint}
      </p>
    </div>
  );
}
