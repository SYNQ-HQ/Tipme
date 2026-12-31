import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import type {
  SendResult,
  WithdrawModel,
} from '@/app/dashboard/withdraw/use-withdraw';
import { arrivesLine } from '@/lib/redesign-withdraw';
import { FEE_DIFFERENCE_NOTE } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import type { InputHandle } from '~/ui/field';
import { Money } from '~/ui/money';
import { Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { DigitsField } from './digits-field';
import { Acts, Pairs, Quiet, useNairaWords } from './parts';
import { useConfirm } from './use-confirm';

/** The keyboard waits for the sheet to arrive. */
const SHEET_IN_MS = 350;

export type Sent = Extract<SendResult, { kind: 'sent' }>;

/**
 * The last step before money moves: where it goes, what arrives, and the withdrawal PIN when one is
 * needed. One press sends one request; useWithdraw() keeps its key, so a second try after an answer that
 * never came can't withdraw twice. Its sheet stays open while `model.busy`.
 */
export function Confirm({
  model,
  needsPin,
  online,
  onClose,
  onSent,
  onPinRefused,
  onForgot,
}: {
  model: WithdrawModel;
  needsPin: boolean;
  online: boolean;
  onClose: () => void;
  onSent: (result: Sent) => void;
  /** Not a wrong try: no PIN set, locked or waiting. The page shows that step instead. */
  onPinRefused: () => void;
  onForgot: () => void;
}) {
  const naira = useNairaWords();
  const input = useRef<InputHandle>(null);
  const { pin, problem, setPin, submit } = useConfirm({
    model,
    needsPin,
    online,
    onClose,
    onSent,
    onPinRefused,
    onRefused: () => input.current?.focus(),
  });
  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), SHEET_IN_MS);
    return () => clearTimeout(timer);
  }, []);
  const { derived, busy, error } = model;
  if (!derived?.figures || derived.chosen === null) return null;
  const { figures, ready, chosen, firstNote, state } = derived;
  const parts = state.partsFor(chosen);
  const amount = naira(chosen);

  return (
    <View testID="withdraw-confirm">
      <Pairs
        rows={[
          ready ? ['To', bankLabel(ready.destination)] : null,
          ['You’ll receive', <Money key="in" minor={figures.receiveMinor} />],
          needsPin ? null : ['Arrives', arrivesLine(firstNote !== null)],
        ]}
      />
      {needsPin && (
        <DigitsField
          ref={input}
          label="Withdrawal PIN"
          length={4}
          secret
          value={pin}
          onChange={setPin}
          onSubmit={() => void submit()}
          problem={problem}
        />
      )}
      <Problem>{error}</Problem>
      <Acts>
        <Button
          full
          label={
            !online
              ? 'Withdraw when you’re back online'
              : busy
                ? 'Sending…'
                : amount
                  ? `Withdraw ${amount}`
                  : 'Withdraw'
          }
          busy={busy}
          disabled={!online}
          onPress={() => void submit()}
        />
      </Acts>
      <Quiet small>Once sent, a withdrawal can’t be cancelled.</Quiet>
      {parts > 1 && <Quiet small>{WITHDRAW_SPLIT_COPY.mayArrive(parts)}</Quiet>}
      {figures.feePaidBy === 'user' && (
        <Quiet small>{FEE_DIFFERENCE_NOTE}</Quiet>
      )}
      <View style={styles.two}>
        <Button
          kind="quiet"
          label="Change amount"
          disabled={busy}
          onPress={onClose}
          style={styles.half}
        />
        {needsPin && (
          <Button
            kind="quiet"
            label="Forgot PIN"
            disabled={busy}
            onPress={onForgot}
            style={styles.half}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  two: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  half: { flexGrow: 1 },
});
