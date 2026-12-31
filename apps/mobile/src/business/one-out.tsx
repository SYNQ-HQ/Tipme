import { useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import type { WithdrawalRow } from '@tipme/contracts';
import { useBusinessOuts } from '@/lib/business/use-business-outs';
import { settledParts } from '@/lib/redesign-withdraw';
import { firstWithdrawalRowNote, partsView } from '@/lib/withdraw-state';
import { Section } from '~/ui/list';
import { Alone, LoadFailed, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { WithdrawalPage } from '~/withdraw/out';
import { useReturn } from '~/withdraw/parts';
import { inBusiness, type InBusiness } from './place';

/** One of the business's withdrawals, from its list: only owners see these. */
export const BusinessOut = inBusiness('Withdrawal', (here) =>
  here.owner ? (
    <One {...here} />
  ) : (
    <Screen title="Withdrawal" small middle>
      <Alone icon="lock" title="Only owners see these" />
    </Screen>
  ),
);

function One({ business }: InBusiness) {
  const { payoutId } = useLocalSearchParams<{ payoutId: string }>();
  const { rows, failed, reload, next, more } = useBusinessOuts(business.id);
  const found = rows?.find((row) => row.payoutId === payoutId) ?? null;
  // The list starts again from its newest when money moves: an older one stays as it was until it is reached.
  const [seen, setSeen] = useState<WithdrawalRow | null>(null);
  if (found && found !== seen) setSeen(found);
  const row = found ?? seen;
  const count = rows?.length ?? 0;
  const looking = !found && !failed && more !== null;
  const another = useEffectEvent(() => more?.());
  // A page more each time one comes without it.
  useEffect(() => {
    if (looking) another();
  }, [looking, count]);
  useReturn(() => void reload());
  if (!row)
    return failed ? (
      <Screen title="Withdrawal" small>
        <LoadFailed onRetry={reload} />
      </Screen>
    ) : !rows || looking ? (
      <Screen title="Withdrawal" small>
        <Section>
          <RowBones rows={2} label="Loading the withdrawal" />
        </Section>
      </Screen>
    ) : (
      <Screen title="Withdrawal" small middle>
        <Alone icon="bank" title="We can’t find this withdrawal" />
      </Screen>
    );
  return (
    <WithdrawalPage
      title="Withdrawal"
      row={row}
      whose="business"
      first={firstWithdrawalRowNote(row, rows, next) !== null}
      // Its sentence already says each half once both are known.
      split={settledParts(row) ? null : partsView(row.parts, 'business')}
      failedFoot={
        <>
          <Button
            full
            kind="purple"
            label="Try again"
            href="/dashboard/business/withdraw"
          />
          <Button
            full
            kind="plain"
            label="Check bank details"
            href="/dashboard/business/details/bank"
          />
        </>
      }
    />
  );
}
