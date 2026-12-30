import { useState } from 'react';
import type { bankLabel } from '@/lib/withdrawal-bank';
import { useBusinessMoney } from '@/app/dashboard/business/sections/use-business-money';
import { businessAmountProblem } from '@/lib/business/money-state';
import { formatNaira } from '@/lib/demo-amount';
import type { AmountModel } from '~/withdraw/model';

/** A withdrawal that has gone: what arrives, what it took, where to, and in how many payments. */
export interface BusinessOut {
  receiveMinor: bigint;
  takenMinor: bigint;
  bank: NonNullable<Parameters<typeof bankLabel>[0]>;
  parts: number;
}

/** A business's money as Withdraw's own amount and PIN steps read it; every rule stays useBusinessMoney()'s. */
export function useBusinessWithdraw(businessId: string, suspended?: string) {
  const money = useBusinessMoney(businessId, suspended);
  const { loaded, state, chosen, summary, raw, setRaw, done, payments } = money;
  const [checked, setChecked] = useState(false);
  const [asked, setAsked] = useState<BusinessOut | null>(null);
  const quote = loaded.kind === 'ready' ? loaded.quote : null;
  const ready = quote?.state === 'ready' ? quote : null;
  const withdrawable = state.withdrawableMinor;
  const over = chosen !== null && chosen > withdrawable;
  const type = (text: string) => {
    setChecked(false);
    setRaw(text);
  };
  const model: AmountModel = {
    raw,
    busy: money.busy,
    checked,
    error: money.error || (over ? businessAmountProblem(quote, chosen) : ''),
    done,
    check: () => setChecked(true),
    type,
    choose: (minor) => type(formatNaira(minor)),
    derived: ready && {
      ready,
      available: BigInt(ready.ledgerMinor),
      withdrawable,
      chosen,
      tooSmall: chosen !== null && !over && !summary,
      figures: summary,
      firstNote: null,
      state: { canWithdraw: state.canWithdraw, partsFor: () => payments },
    },
    send: async (pin) => {
      if (ready && summary && chosen !== null)
        setAsked({
          receiveMinor: summary.receiveMinor,
          takenMinor: chosen,
          bank: ready.destination,
          parts: payments,
        });
      const result = await money.send(pin);
      return result.kind === 'sent'
        ? // It has been shown since the answer came (`out`); the balance was only read again after it.
          { kind: 'blocked' }
        : result;
    },
  };
  return {
    money,
    model,
    /** The one that has just gone. */
    out: done ? asked : null,
  };
}
