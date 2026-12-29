import type { WithdrawalRow } from '@tipme/contracts';
import { useWithdraw } from '@/app/dashboard/withdraw/use-withdraw';
import { backMinor, outWords, whenAt } from '@/lib/redesign-withdraw';
import { followPath } from '~/home/now-card';
import { ListRow, Section } from '~/ui/list';
import { Money } from '~/ui/money';
import { LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** Every withdrawal, newest first; each opens over this list. */
export function Withdrawals() {
  const model = useWithdraw();
  const { rows, failed, refreshFailed, next, onMore } = model.history;
  if (!rows)
    return (
      <Screen title="Withdrawals" testID="withdrawals">
        {failed ? (
          <LoadFailed onRetry={async () => model.reloadAll()} />
        ) : (
          <Section>
            <RowBones rows={4} label="Loading your withdrawals" />
          </Section>
        )}
      </Screen>
    );
  return (
    <Screen
      title="Withdrawals"
      testID="withdrawals"
      reads={[{ reload: async () => model.reloadAll() }]}
    >
      {refreshFailed && (
        <Notice quiet icon="info" body="This list didn’t refresh." />
      )}
      <Section>
        {rows.length > 0 ? (
          rows.map((row) => <OutRow key={row.payoutId} row={row} />)
        ) : (
          <ListRow title="Your withdrawals will show here" ink="quiet" />
        )}
      </Section>
      {next && <Button full kind="quiet" label="Show more" onPress={onMore} />}
      <Section>
        <ListRow
          title="Why money is sometimes held"
          href="/dashboard/withdrawals/held"
        />
      </Section>
    </Screen>
  );
}

function OutRow({ row }: { row: WithdrawalRow }) {
  const t = useTheme();
  const { tag } = outWords(row, { first: false });
  const back = backMinor(row);
  const state = tag.text.startsWith('Sent') ? 'Sent' : tag.text;
  return (
    <ListRow
      title={<Money minor={row.amountMinor} />}
      small={
        back === null ? (
          whenAt(row.requestedAt)
        ) : back === BigInt(row.amountMinor) ? (
          'Back in your balance'
        ) : (
          <>
            <Money minor={back} /> is back in your balance
          </>
        )
      }
      value={tag.tone === 'bad' ? <Txt color={t.bad}>{state}</Txt> : state}
      href={followPath(row.payoutId)}
      role="button"
    />
  );
}

/** Why a tip or a withdrawal can wait. */
export function WhyHeld() {
  const t = useTheme();
  return (
    <Screen title="Why money is held" small testID="why-held">
      <Txt color={t.ink}>
        A new tip can wait a short while before you withdraw it, in case the
        person who paid says it wasn’t them.
      </Txt>
      <Txt color={t.ink}>
        If something needs a second look, or we need to confirm who you are, a
        withdrawal can wait too. Your money stays safe in your balance.
      </Txt>
      <Section>
        <ListRow title="Ask us about it" href="/dashboard/help" />
      </Section>
    </Screen>
  );
}
