import { StyleSheet, View } from 'react-native';
import type { WithdrawalRow } from '@tipme/contracts';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import {
  BACK,
  backMinor,
  outKind,
  outWords,
  type OutKind,
} from '@/lib/redesign-withdraw';
import { firstWithdrawalRowNote, partsView } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import type { IconName } from '~/ui/icon';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { JustSent } from './history';
import { Mark } from './page';

const MARK: Record<OutKind, readonly [IconName, 'good' | 'bad' | 'wait']> = {
  leaving: ['check', 'good'],
  way: ['check', 'good'],
  paid: ['check', 'good'],
  review: ['clock', 'wait'],
  partly: ['clock', 'wait'],
  failed: ['x', 'bad'],
  reversed: ['undo', 'wait'],
};

/** One withdrawal: how it went, in a word and in figures. It follows the list live. */
export function Out({
  model,
  row,
  sent,
  holder,
  onBank,
}: {
  model: WithdrawModel;
  row: WithdrawalRow;
  sent: JustSent | null;
  /** The name on the bank account there is now. */
  holder: string | null;
  onBank: () => void;
}) {
  const t = useTheme();
  const { rows, next } = model.history;
  const mine = sent?.row.payoutId === row.payoutId ? sent : null;
  const kind = outKind(row);
  const { title, body } = outWords(row, {
    first: firstWithdrawalRowNote(row, rows, next) !== null,
  });
  const failed = kind === 'failed';
  const back = backMinor(row);
  const split = partsView(row.parts);
  // A failed one may have gone to an earlier account, whose name isn't known here.
  const bank = model.derived?.ready?.destination;
  const same =
    bank?.last4 === row.bank?.last4 && bank?.bankName === row.bank?.bankName;
  const [icon, tone] = MARK[kind];
  return (
    <Screen
      testID="withdrawal"
      foot={
        failed && (
          <Button
            full
            kind="purple"
            label="Check bank details"
            onPress={onBank}
          />
        )
      }
    >
      <View style={styles.top} accessibilityLiveRegion="polite">
        <Mark key={tone} icon={icon} tone={tone} />
        <Txt kind="lead" color={t.ink} center accessibilityRole="header">
          {failed ? (
            <>
              <Money minor={row.amountMinor} /> didn’t reach your bank
            </>
          ) : title.amount ? (
            <>
              <Money minor={row.amountMinor} />{' '}
              {kind === 'leaving' ? 'is on its way' : title.text}
            </>
          ) : (
            title.text.replace(/\.$/, '')
          )}
        </Txt>
        <Txt color={t.cardQuiet} center style={styles.body}>
          {failed ? BACK : body}
        </Txt>
      </View>
      <Section
        foot={
          failed
            ? 'Check the account number, then try again.'
            : mine && model.copy.withdrawNotice
        }
      >
        {row.bank && <ValueRow label="To">{bankLabel(row.bank)}</ValueRow>}
        {failed && holder && same && (
          <ValueRow label="Name on account">{holder}</ValueRow>
        )}
        {mine ? (
          <ValueRow label="From your balance">
            <Money minor={mine.takenMinor} />
          </ValueRow>
        ) : (
          !failed && (
            <ValueRow label="Amount">
              <Money minor={row.amountMinor} />
            </ValueRow>
          )
        )}
        {mine && mine.takenMinor > BigInt(row.amountMinor) && (
          <ValueRow label="Transfer fee">
            <Money minor={mine.takenMinor - BigInt(row.amountMinor)} />
          </ValueRow>
        )}
        {back !== null && (
          <ValueRow label="Back in your balance">
            <Money minor={back} />
          </ValueRow>
        )}
      </Section>
      {split && (
        <Section name="Payments">
          {split.parts.map((part, i) => (
            <ListRow
              key={i}
              title={<Money minor={part.amountMinor} />}
              value={part.words}
            />
          ))}
        </Section>
      )}
      {!mine && !failed && kind !== 'paid' && (
        <Section>
          <ListRow title="Get help with this" href="/dashboard/help" />
        </Section>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 4, marginTop: 24, marginBottom: 20 },
  body: { maxWidth: 320 },
});
