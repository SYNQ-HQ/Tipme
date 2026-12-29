import { useEffect, useRef, useState } from 'react';
import { withdrawalMinimumMinor } from '@tipme/domain';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { amountHint, quickAmounts } from '@/lib/poster-withdraw';

/**
 * How much to withdraw, without its drawing. It opens on everything that can go now; with amounts hidden it
 * opens empty, so nothing gives the balance away.
 */
export function useAmount({
  model,
  online,
  sending,
}: {
  model: WithdrawModel;
  online: boolean;
  /** The last step is open: the amount must not move under it. */
  sending: boolean;
}) {
  const hidden = useAmountsHidden();
  // Chosen with a button while amounts are hidden: shown as dots, always as many.
  const [masked, setMasked] = useState(false);
  // The amount this form filled in by itself, until the person changes it.
  const filled = useRef<bigint | null>(null);
  const touched = useRef(false);
  // What is there was typed, not filled in or picked.
  const typed = useRef(false);
  const { derived, raw, choose, done } = model;
  const withdrawable = derived?.withdrawable ?? null;
  const chosen = derived?.chosen ?? null;
  // Sent: the form starts again on what is left.
  const lastDone = useRef(done);
  useEffect(() => {
    if (lastDone.current !== done) touched.current = false;
    lastDone.current = done;
    if (touched.current || sending || hidden || withdrawable === null) return;
    if (raw !== '' && chosen !== filled.current) return;
    if (chosen === withdrawable) return;
    filled.current = withdrawable;
    typed.current = false;
    choose(withdrawable);
  }, [withdrawable, chosen, raw, sending, hidden, done, choose]);
  if (!derived) return null;
  const hint = amountHint({
    chosen,
    withdrawable: derived.withdrawable,
    available: derived.available,
    tooSmallShown: model.checked && derived.tooSmall,
    error: model.error,
  });
  const over = chosen !== null && chosen > derived.withdrawable;
  const quick = quickAmounts(derived.withdrawable, withdrawalMinimumMinor());
  return {
    derived,
    chosen,
    hidden,
    /** What is typed so far, without the sign. */
    shown: raw.replace(/^₦\s*/, ''),
    dots: masked && hidden,
    /** What is wrong with it, or ''. With amounts hidden, the refusal says so without the figure. */
    problem: !hint.bad
      ? ''
      : hidden && over
        ? 'That’s more than you can withdraw now.'
        : hint.text,
    off: !online || !derived.state.canWithdraw || model.busy,
    fee: derived.figures ?? derived.ready,
    quick,
    picked: quick.find(({ minor }) => minor === chosen)?.label ?? null,
    isTyped: () => typed.current,
    type: (text: string) => {
      touched.current = true;
      typed.current = true;
      setMasked(false);
      model.type(text);
    },
    pick: (label: string) => {
      const picked = quick.find((one) => one.label === label);
      if (!picked) return;
      touched.current = true;
      typed.current = false;
      setMasked(hidden);
      choose(picked.minor);
    },
    /** On to the last step: what is there stays, whatever is read next. */
    keep: () => {
      touched.current = true;
    },
  };
}
