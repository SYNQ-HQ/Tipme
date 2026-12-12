'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { CollectBankForm } from '@/app/dashboard/withdraw/collect-bank-form';
import { Money } from '@/components/money';
import type { PosterWithdrawPhase } from '@/lib/poster-withdraw';

/**
 * Every screen where nothing can be sent yet (Task 5 builds the reference's banners, pills and the
 * add-bank sheet). Task 1 stub: today's words and today's You collect form, plainly.
 */
export function StatePanel({
  model,
  phase,
  pilotNotice,
}: {
  model: WithdrawModel;
  phase: Exclude<PosterWithdrawPhase, 'failed' | 'loading' | 'amount'>;
  pilotNotice?: ReactNode;
}) {
  const { collect, onItsWay, derived } = model;
  if (phase === 'collect-bank' && collect)
    return (
      <div className="dpw-main">
        <CollectBankForm
          bank={collect.readdBank ? null : collect.bank}
          read={collect}
          banks={model.banks}
          onCheckAgain={model.reloadCollect}
          onAdded={(state) => {
            void model.reloadCollect();
            if (state === 'verified') model.reloadAll();
          }}
        />
      </div>
    );
  if (phase === 'collect-coming' && onItsWay)
    return (
      <div className="dpw-main">
        <h2>{onItsWay.figure.caption}</h2>
        <p data-testid="withdraw-collect-figure">
          <Money minor={onItsWay.figure.minor} />
        </p>
        <p>{onItsWay.lamp.text}</p>
        {onItsWay.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {pilotNotice}
      </div>
    );
  if (!derived) return null;
  const { notice } = derived;
  return (
    <div className="dpw-main">
      <h2>{notice.title}</h2>
      <p>
        {notice.body}
        {notice.href && notice.linkLabel && (
          <>
            {' '}
            <Link href={notice.href}>{notice.linkLabel}</Link>
          </>
        )}
      </p>
      {pilotNotice}
    </div>
  );
}
