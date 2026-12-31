import { useWithdraw } from '@/app/dashboard/withdraw/use-withdraw';
import type { OwnPayoutDestinationState } from '@tipme/contracts';
import { useWithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { usePanel } from '@/components/dashboard/use-panel';
import { useOnline } from '@/components/use-online';
import { holderName } from '@/lib/bank-holder-name';
import { posterWithdrawPhase } from '@/lib/poster-withdraw';
import type { Sent } from './confirm';
import type { JustSent } from './history';

/**
 * What Withdraw knows, without its drawing: every read, rule and request is useWithdraw()'s, the hook the
 * website's Withdraw calls too, and the PIN's rules are the server's.
 */
export function useWithdrawal() {
  const model = useWithdraw();
  const pin = useWithdrawalPin();
  const online = useOnline();
  const own = usePanel<OwnPayoutDestinationState>('/v1/me/payout-destination', {
    resync: false,
  });
  const { balance, collect, collecting, onItsWay, latest, derived } = model;
  const phase = posterWithdrawPhase({
    balanceFailed: balance.error === 'load',
    collectFailed: model.collectFailed,
    summaryRead: balance.data !== null,
    collectKnown: model.collectKnown,
    collecting: collect !== null && collecting,
    collectComing: collect !== null && onItsWay !== null,
    quoteSettled: Boolean(latest.data || latest.error || latest.needsCheck),
    readyWithMoney: derived?.readyWithMoney ?? false,
  });
  return {
    model,
    pin,
    online,
    own,
    phase,
    needsPin: pin.state?.required ?? false,
    waiting: phase === 'loading' || (phase === 'amount' && !pin.known),
    /** Held back while a payment is being questioned. */
    questioned: BigInt(
      collect?.disputeHeldMinor ?? balance.data?.disputeHeldMinor ?? '0',
    ),
    holder: holderName(
      collect ? collect.bank?.accountName : own.data?.destination?.accountName,
    ),
    /** Null once a bank can be changed again. */
    heldUntil: own.data?.bankChangesFrom ?? null,
    reload: async () => {
      await (balance.error === 'load'
        ? balance.reload()
        : model.reloadCollect());
    },
    readAgain: () =>
      Promise.all([
        model.reloadAll(),
        model.reloadCollect(),
        own.reload(),
        pin.reload(),
      ]),
    /** The withdrawal just asked for, as its row will be once the list has it. */
    rowFor: (result: Sent): JustSent => ({
      takenMinor: result.amountMinor,
      row: {
        payoutId: result.payoutId,
        requestedAt: new Date().toISOString(),
        paidAt: null,
        currency: 'NGN',
        amountMinor: result.receiveMinor.toString(),
        state: 'requested',
        bank: derived?.ready?.destination ?? null,
        parts: null,
      },
    }),
  };
}
