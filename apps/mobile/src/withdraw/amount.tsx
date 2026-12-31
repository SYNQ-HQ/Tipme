import {
  useEffect,
  useEffectEvent,
  useRef,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { withdrawalMinimumMinor } from '@tipme/domain';
import { formatNaira } from '@/lib/demo-amount';
import { groupDigits } from '@/lib/redesign-withdraw';
import { FEE_DIFFERENCE_NOTE } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import { useKeys } from '~/pad/keys';
import { useComeBack } from '~/ui/bar';
import { ListRow, Section, type InputHandle } from '~/ui/list';
import { Money, Sentence } from '~/ui/money';
import { Chips } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useBigWords, useTheme } from '~/ui/theme';
import { moneyFace } from '~/ui/type';
import { AmountBox, FIGURES, PICKS, sizeOf, WaitBones } from './amount-look';
import type { AmountModel } from './model';
import { AWAY, Wrong } from './page';
import { useAmount } from './use-amount';

/** Too little is said once typing has paused: every amount starts out too small. */
const PAUSE_MS = 700;
const MASK = '••••';
/** How much, where it goes and what arrives; the fee's own words are never hidden with the balance. */
export function Amount({
  model,
  online,
  sending,
  top,
  children,
  note = FEE_DIFFERENCE_NOTE,
  onBank,
  onContinue,
}: {
  model: Omit<AmountModel, 'send'>;
  online: boolean;
  sending: boolean;
  /** Said before anything else. */
  top?: ReactNode;
  children?: ReactNode;
  /** Under what arrives, for someone who pays the fee themselves. */
  note?: string;
  /** None for someone who can't change where it goes. */
  onBank?: () => void;
  onContinue: () => void;
}) {
  const t = useTheme();
  const big = useBigWords();
  const field = useRef<InputHandle>(null);
  useComeBack(() => field.current?.focus());
  const amount = useAmount({ model, online, sending });
  const paused = useEffectEvent(() => model.check());
  useEffect(() => {
    const later = setTimeout(() => paused(), PAUSE_MS);
    return () => clearTimeout(later);
  }, [model.raw]);
  // What was there when a new amount was started: the phone's field keeps it until this page has answered,
  // so quick typing brings it more than once.
  const old = useRef('');
  if (!amount) return <AmountWait />;
  const { derived, chosen, shown, dots, off, fee, quick } = amount;
  const { ready, figures, tooSmall } = derived;
  const typed = (text: string) => {
    const plain = text.replace(/[^\d.]/g, '');
    const before = amount.isTyped() ? old.current : shown.replaceAll(',', '');
    let next = plain;
    if (before && plain.length > before.length && plain.startsWith(before)) {
      next = plain.slice(before.length);
      old.current = before;
    } else old.current = '';
    amount.type(groupDigits(next));
  };
  const text = `₦${dots ? MASK : shown}`;
  const wrong =
    model.checked && tooSmall
      ? `The smallest withdrawal is ${formatNaira(withdrawalMinimumMinor())}.`
      : amount.problem;
  const user = fee?.feePaidBy === 'user';
  const chips = quick.length > 0 && (
    <Chips
      {...PICKS}
      label="Quick amounts"
      options={quick.map(({ label }) => ({
        id: label,
        label: label === 'All of it' ? 'All' : label,
        disabled: off,
      }))}
      value={amount.picked}
      onChange={amount.pick}
    />
  );
  return (
    <Screen
      testID="withdraw"
      offline={AWAY}
      foot={
        <View style={styles.foot}>
          {!big && chips}
          <Button
            full
            kind="purple"
            label="Continue"
            disabled={off || chosen === null || chosen <= 0n || !figures}
            onPress={() => {
              amount.keep();
              onContinue();
            }}
          />
        </View>
      }
    >
      {top}
      <AmountBox
        bad={wrong !== ''}
        under={
          <Wrong
            quiet={
              <Sentence text={`${formatNaira(derived.withdrawable)} ready`} />
            }
          >
            {wrong}
          </Wrong>
        }
      >
        <Figures
          ref={field}
          accessibilityLabel="Amount to withdraw, in naira"
          accessibilityValue={dots ? { text: 'Amount hidden' } : undefined}
          autoFocus
          keyboardType="decimal-pad"
          keyboardAppearance={t.dark ? 'dark' : 'light'}
          selectionColor={t.link}
          maxFontSizeMultiplier={1.2}
          value={text}
          onChangeText={typed}
          style={[
            FIGURES,
            moneyFace(700),
            { color: t.ink, fontSize: sizeOf(text) },
          ]}
        />
      </AmountBox>
      {/* The largest words need the room over the number pad for the figures. */}
      {big && chips}
      <Section foot={(user && note) || undefined}>
        {ready && (
          <ListRow
            title="To"
            value={bankLabel(ready.destination)}
            chev={Boolean(onBank)}
            onPress={onBank}
          />
        )}
        <ListRow
          title="You’ll receive"
          small={
            fee ? (
              // The fee is the same for everyone, so it stays in sight while amounts are hidden.
              <>
                {user
                  ? `After the ${formatNaira(fee.feeMinor)} transfer fee`
                  : 'No transfer fee'}
              </>
            ) : undefined
          }
          strong
          value={<Money minor={figures?.receiveMinor ?? 0n} />}
        />
      </Section>
      {children}
    </Screen>
  );
}

/** The field itself. The keys drawn on an iPad's sheet do what typing in it does. */
function Figures({
  value,
  onChangeText,
  ...field
}: ComponentProps<typeof TextInput> & {
  value: string;
  onChangeText: (text: string) => void;
}) {
  const keys = useKeys(
    (key) => onChangeText(key === null ? value.slice(0, -1) : value + key),
    true,
  );
  return (
    <TextInput
      {...field}
      value={value}
      onChangeText={onChangeText}
      showSoftInputOnFocus={!keys}
      // Else an empty bar stays at the bottom of the screen.
      disableKeyboardShortcuts={keys}
    />
  );
}

/** Before it is known what can be withdrawn. */
export const AmountWait = () => (
  <Screen testID="withdraw" offline={AWAY}>
    <View
      accessible
      accessibilityLabel="Loading what you can withdraw"
      accessibilityState={{ busy: true }}
    >
      <WaitBones />
    </View>
  </Screen>
);

const styles = StyleSheet.create({
  foot: { gap: 10 },
});
