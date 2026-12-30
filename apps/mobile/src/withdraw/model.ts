import type {
  SendResult,
  WithdrawDerived,
  WithdrawModel,
} from '@/app/dashboard/withdraw/use-withdraw';
import type { bankLabel } from '@/lib/withdrawal-bank';

/**
 * What asking for an amount and confirming it need, of a person's own balance or of a business's share. The
 * website's useWithdraw() is one; business/withdraw-model.ts makes one of useBusinessMoney().
 */
export interface AmountModel extends Pick<
  WithdrawModel,
  'raw' | 'busy' | 'checked' | 'error' | 'check' | 'type' | 'choose'
> {
  /** Another one each time a withdrawal has gone. */
  done: unknown;
  derived:
    | (Pick<
        WithdrawDerived,
        | 'ready'
        | 'available'
        | 'withdrawable'
        | 'chosen'
        | 'tooSmall'
        | 'figures'
        | 'firstNote'
      > & {
        state: Pick<WithdrawDerived['state'], 'canWithdraw' | 'partsFor'>;
      })
    | null;
  /** `gone`: it has gone, and what it opened says so already. */
  send: (pin?: string) => Promise<SendResult | { kind: 'gone' }>;
}

/** A withdrawal that has gone: what arrives, what it took, where to, and in how many payments. */
export interface Out {
  receiveMinor: bigint;
  takenMinor: bigint;
  bank: NonNullable<Parameters<typeof bankLabel>[0]>;
  parts: number;
}
