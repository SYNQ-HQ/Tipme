import { useEffect, useRef, useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import { withdrawalMinimumMinor } from '@tipme/domain';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { amountHint, quickAmounts } from '@/lib/poster-withdraw';
import { arrivesLine, groupDigits } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { AmountField, type InputHandle } from '~/ui/field';
import { Money } from '~/ui/money';
import { Chips } from '~/ui/parts';
import { Button } from '~/ui/press';
import { MONEY_FONT, Txt } from '~/ui/type';
import { useTheme } from '~/ui/theme';
import { Pairs } from './parts';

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
  const hidden = useAmountsHidden();
  const [empty, setEmpty] = useState(false);
  // Chosen with a button while amounts are hidden: shown as dots, always as many.
  const [masked, setMasked] = useState(false);
  // The amount this form filled in by itself, until the person changes it.
  const filled = useRef<bigint | null>(null);
  const touched = useRef(false);
  const { derived, raw, choose, done } = model;
  const withdrawable = derived?.withdrawable ?? null;
  const chosen = derived?.chosen ?? null;
  // Sent: the form starts again on what is left.
  const lastDone = useRef(done);
  useEffect(() => {
    if (lastDone.current !== done) touched.current = false;
    lastDone.current = done;
    if (touched.current || sending || hidden || withdrawable === null) return;
    if (raw !== '' && chosen !== filled.current) return;
    if (chosen === withdrawable) return;
    filled.current = withdrawable;
    choose(withdrawable);
  }, [withdrawable, chosen, raw, sending, hidden, done, choose]);
  if (!derived) return null;
  const { ready, available, figures, tooSmall, firstNote, state } = derived;
  const total = BigInt(model.money?.totalMinor ?? available);
  const hint = amountHint({
    chosen,
    withdrawable: derived.withdrawable,
    available,
    tooSmallShown: model.checked && tooSmall,
    error: model.error,
  });
  const problem = empty
    ? 'Enter an amount to withdraw.'
    : !hint.bad
      ? ''
      : // With amounts hidden, the refusal says so without the figure.
        hidden && chosen !== null && chosen > derived.withdrawable
        ? 'That’s more than you can withdraw now.'
        : hint.text;
  const off = !online || !state.canWithdraw || model.busy;
  const fee = figures ?? ready;
  const quick = quickAmounts(derived.withdrawable, withdrawalMinimumMinor());
  const dots = masked && hidden;
  const shown = raw.replace(/^₦\s*/, '');
  const type = (text: string) => {
    touched.current = true;
    setEmpty(false);
    setMasked(false);
    const value = dots ? text.replaceAll('•', '') : text;
    // Commas go in only while typing at the end, so the caret never jumps.
    const atEnd = dots || value.startsWith(shown) || shown.startsWith(value);
    model.type(atEnd ? groupDigits(value) : value);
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
    touched.current = true;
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
          value={quick.find(({ minor }) => minor === chosen)?.label ?? null}
          onChange={(label) => {
            const picked = quick.find((one) => one.label === label);
            if (!picked) return;
            touched.current = true;
            setEmpty(false);
            setMasked(hidden);
            choose(picked.minor);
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
                  <Txt
                    weight={700}
                    color={t.sheetInk}
                    style={{ fontFamily: MONEY_FONT[700] }}
                  >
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
