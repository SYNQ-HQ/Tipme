import { useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { formatNaira } from '@/lib/demo-amount';
import { arrivesLine, groupDigits } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { AmountField, type InputHandle } from '~/ui/field';
import { Money } from '~/ui/money';
import { Chips } from '~/ui/parts';
import { Button } from '~/ui/press';
import { moneyFace, Txt } from '~/ui/type';
import { useTheme } from '~/ui/theme';
import { Pairs } from './parts';
import { useAmount } from './use-amount';

const MASK = '••••';

/**
 * How much, and what that means: where it goes, the fee, what arrives and what is left. It opens on
 * everything that can go now; with amounts hidden it opens empty, so nothing gives the balance away.
 */
export function AmountForm({
  model,
  online,
  holder,
  sending,
  input,
  onContinue,
}: {
  model: WithdrawModel;
  online: boolean;
  holder: string | null;
  /** The last step is open: the amount must not move under it. */
  sending: boolean;
  input: RefObject<InputHandle | null>;
  onContinue: () => void;
}) {
  const t = useTheme();
  const [empty, setEmpty] = useState(false);
  const amount = useAmount({ model, online, sending });
  if (!amount) return null;
  const { derived, chosen, shown, dots, off, fee, quick } = amount;
  const { ready, available, figures, firstNote } = derived;
  const total = BigInt(model.money?.totalMinor ?? available);
  const problem = empty ? 'Enter an amount to withdraw.' : amount.problem;
  const type = (text: string) => {
    setEmpty(false);
    const value = dots ? text.replaceAll('•', '') : text;
    // Commas go in only while typing at the end, so the caret never jumps.
    const atEnd = dots || value.startsWith(shown) || shown.startsWith(value);
    amount.type(atEnd ? groupDigits(value) : value);
  };
  const submit = () => {
    if (off) return;
    if (chosen === null || chosen <= 0n) {
      setEmpty(true);
      input.current?.focus();
      return;
    }
    if (figures === null) {
      model.check();
      input.current?.focus();
      return;
    }
    amount.keep();
    input.current?.blur();
    onContinue();
  };
  return (
    <>
      <AmountField
        ref={input}
        testID="withdraw-amount"
        label="Amount to withdraw, in naira"
        problem={problem}
        keyboardType="decimal-pad"
        inputMode="decimal"
        editable={!off}
        value={dots ? MASK : shown}
        accessibilityValue={dots ? { text: 'Amount hidden' } : undefined}
        onChangeText={type}
        onBlur={model.check}
        onSubmitEditing={submit}
      />
      <View style={styles.quick}>
        <Chips
          fill
          on="sheet"
          label="Quick amounts"
          options={quick.map(({ label }) => ({
            id: label,
            label,
            disabled: off,
          }))}
          value={amount.picked}
          onChange={(label) => {
            setEmpty(false);
            amount.pick(label);
          }}
        />
      </View>
      <Pairs
        rows={[
          ready ? ['To', bankLabel(ready.destination)] : null,
          holder ? ['Name on account', holder] : null,
          fee
            ? [
                'Transfer fee',
                fee.feePaidBy === 'tipme' ? (
                  'Free'
                ) : (
                  // The fee is the same for everyone, so it stays in sight while amounts are hidden.
                  <Txt weight={700} color={t.sheetInk} style={moneyFace(700)}>
                    {formatNaira(fee.feeMinor)}
                  </Txt>
                ),
              ]
            : null,
          [
            'You’ll receive',
            <Money key="in" minor={figures?.receiveMinor ?? 0n} />,
          ],
          [
            'Left in your balance',
            <Money
              key="left"
              minor={figures && chosen !== null ? total - chosen : total}
            />,
          ],
          ['Arrives', arrivesLine(firstNote !== null)],
        ]}
      />
      <Button
        full
        label={online ? 'Continue' : 'Withdraw when you’re back online'}
        disabled={off}
        onPress={submit}
      />
    </>
  );
}

const styles = StyleSheet.create({ quick: { marginTop: 8 } });
