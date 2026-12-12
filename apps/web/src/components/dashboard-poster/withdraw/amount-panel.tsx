'use client';
import type { ReactNode } from 'react';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { Money } from '@/components/money';
import { bankLine } from '@/lib/withdrawal-bank';
import { BankCard } from './bank-card';

/**
 * The amount panel (Task 2 builds the reference's field, chips, hint, hold circle and Continue).
 * Task 1 stub: the field and today's words, plainly. It sends nothing.
 */
export function AmountPanel({
  model,
  pilotNotice,
}: {
  model: WithdrawModel;
  pilotNotice?: ReactNode;
}) {
  const { derived } = model;
  if (!derived) return null;
  const bank = derived.ready ? bankLine(derived.ready.destination) : null;
  return (
    <div className="dpw-main">
      <label htmlFor={`${model.id}-amount`} className="dpw-label">
        How much?
      </label>
      <div className="dpw-amtin">
        <span>₦</span>
        <input
          id={`${model.id}-amount`}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={model.raw}
          onChange={(event) => model.type(event.target.value)}
          onBlur={model.check}
        />
      </div>
      <p className="dpw-hint">
        Available: <Money minor={derived.withdrawable} />
      </p>
      {bank && <BankCard line={bank} href="/dashboard/settings#get-paid" />}
      {pilotNotice}
    </div>
  );
}
