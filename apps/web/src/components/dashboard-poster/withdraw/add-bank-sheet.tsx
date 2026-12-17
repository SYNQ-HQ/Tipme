'use client';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { CollectBankForm } from '@/app/dashboard/withdraw/collect-bank-form';
import { PosterSheet } from '../poster-sheet';

/**
 * The reference's add-bank sheet (every-screen.html 1981–1984) for You collect: today's
 * CollectBankForm with exactly today's props (Flag F3), so the same name check, email code and
 * requests; only its look changes, by CSS (.dpw-sheet in the lower sheet).
 */
export function AddBankSheet({
  open,
  onClose,
  model,
}: {
  open: boolean;
  onClose: () => void;
  model: WithdrawModel;
}) {
  const { collect } = model;
  if (!collect) return null;
  return (
    <PosterSheet
      open={open}
      onClose={onClose}
      title="Add a bank account"
      className="dpw-sheet"
    >
      <CollectBankForm
        bank={collect.readdBank ? null : collect.bank}
        read={collect}
        banks={model.banks}
        banksFailed={model.banksFailed}
        onRetryBanks={model.retryBanks}
        onCheckAgain={model.reloadCollect}
        onAdded={(state) => {
          void model.reloadCollect();
          if (state === 'verified') model.reloadAll();
        }}
      />
    </PosterSheet>
  );
}
