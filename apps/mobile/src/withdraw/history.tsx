import { StyleSheet, View } from 'react-native';
import type { WithdrawalRow } from '@tipme/contracts';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import {
  backMinor,
  outKind,
  outSteps,
  outWords,
  whenAt,
} from '@/lib/redesign-withdraw';
import { firstWithdrawalRowNote, partsView } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Money } from '~/ui/money';
import { Bones, Card, Row, Steps, Tag } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Acts, GoButton, Pairs, Quiet } from './parts';

/** What is back in the balance, in the green of a done thing. */
const BACK_INK = '#8ce8b4';

/** Every withdrawal, newest first; each opens its own sheet. */
export function WithdrawHistory({
  model,
  onOpen,
}: {
  model: WithdrawModel;
  onOpen: (payoutId: string) => void;
}) {
  const t = useTheme();
  const { rows, failed, refreshFailed, next, onMore } = model.history;
  return (
    <Card title="Your withdrawals" testID="withdrawals">
      {rows === null ? (
        failed ? (
          <View accessibilityLiveRegion="polite" style={styles.failed}>
            <Txt color={t.cardQuiet}>We couldn’t load your withdrawals.</Txt>
            <Button
              small
              kind="card"
              label="Try again"
              onPress={model.reloadAll}
            />
          </View>
        ) : (
          <Bones label="Loading your withdrawals" heights={[48, 48]} />
        )
      ) : rows.length === 0 ? (
        <Txt color={t.cardQuiet}>Withdrawals you make will be listed here.</Txt>
      ) : (
        rows.map((row, i) => (
          <OutRow
            key={row.payoutId}
            row={row}
            first={i === 0}
            onOpen={() => onOpen(row.payoutId)}
          />
        ))
      )}
      {rows !== null && refreshFailed && (
        <Txt color={t.cardQuiet} accessibilityLiveRegion="polite">
          We couldn’t refresh this list. What you see may be out of date.
        </Txt>
      )}
      {next && (
        <Button
          full
          small
          kind="card"
          label="Show more"
          onPress={onMore}
          style={styles.more}
        />
      )}
    </Card>
  );
}

function OutRow({
  row,
  first,
  onOpen,
}: {
  row: WithdrawalRow;
  first: boolean;
  onOpen: () => void;
}) {
  const t = useTheme();
  const { tag } = outWords(row, { first: false });
  const back = backMinor(row);
  const when = `${whenAt(row.requestedAt)}${row.bank ? ` to ${bankLabel(row.bank)}` : ''}`;
  return (
    <Row
      first={first}
      lines={4}
      title={<Money minor={row.amountMinor} />}
      small={
        back === null ? (
          when
        ) : (
          <>
            {`${when}\n`}
            {/* A failed payout, or part, is released back (withdraw-money-lines.test.mjs). */}
            <Txt kind="tiny" color={BACK_INK}>
              Back in your balance: <Money minor={back} />
            </Txt>
          </>
        )
      }
      onPress={onOpen}
      end={
        outKind(row) === 'paid' ? (
          <Txt kind="tiny" color={t.cardQuiet}>
            {tag.text}
          </Txt>
        ) : (
          <Tag tone={tag.tone}>{tag.text}</Tag>
        )
      }
    />
  );
}

/** What was asked for, kept until the list has the withdrawal's own row. */
export type JustSent = { row: WithdrawalRow; takenMinor: bigint };

export const rowOf = (
  model: WithdrawModel,
  payoutId: string,
  sent: JustSent | null,
): WithdrawalRow | null =>
  model.history.rows?.find((row) => row.payoutId === payoutId) ??
  (sent?.row.payoutId === payoutId ? sent.row : null);

/** Its sheet's name; `amount` is null while amounts are hidden. */
export function withdrawalTitle(
  row: WithdrawalRow,
  amount: string | null,
): string {
  const { title } = outWords(row, { first: false });
  return title.amount
    ? `${amount ?? 'Your withdrawal'} ${title.text}`
    : title.text;
}

/** One withdrawal: where it is, step by step, and what can be done about it. Follows the list live. */
export function Withdrawal({
  model,
  row,
  sent,
  onRetry,
}: {
  model: WithdrawModel;
  row: WithdrawalRow;
  sent: JustSent | null;
  onRetry: () => void;
}) {
  const t = useTheme();
  const { rows, next } = model.history;
  const mine = sent?.row.payoutId === row.payoutId ? sent : null;
  const kind = outKind(row);
  const { body } = outWords(row, {
    first: firstWithdrawalRowNote(row, rows, next) !== null,
  });
  const split = partsView(row.parts);
  return (
    <View testID="withdrawal">
      <View accessibilityLiveRegion="polite">
        <Quiet>{body}</Quiet>
        <Pairs
          rows={[
            row.bank ? ['To', bankLabel(row.bank)] : null,
            ['Amount', <Money key="amount" minor={row.amountMinor} />],
            // Only for the one just asked for: the list doesn't say what was taken or the fee.
            mine
              ? [
                  'Taken from your balance',
                  <Money key="taken" minor={mine.takenMinor} />,
                ]
              : null,
          ]}
        />
        {split && (
          <View accessibilityLabel="Payments" style={styles.parts}>
            {split.parts.map((part, i) => (
              <Txt key={i} kind="small" color={t.sheetInk}>
                <Money minor={part.amountMinor} /> {part.words}
              </Txt>
            ))}
          </View>
        )}
        <Steps steps={outSteps(row)} />
      </View>
      {mine && model.copy.withdrawNotice && (
        <Quiet small>{model.copy.withdrawNotice}</Quiet>
      )}
      {kind === 'failed' ? (
        <Acts>
          <Button full label="Try again" onPress={onRetry} />
          <GoButton
            label="Change bank account"
            href="/dashboard/settings#get-paid"
          />
        </Acts>
      ) : (
        kind !== 'paid' && (
          <Acts>
            <GoButton label="Get help with this" href="/dashboard/help" />
          </Acts>
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  failed: { gap: 12 },
  more: { marginTop: 10 },
  parts: { gap: 6, marginVertical: 8 },
});
