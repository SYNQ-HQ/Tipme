import { useState, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { ListField, type InputHandle } from './list';
import { Problem, words } from './parts';
import { RADIUS, useTheme } from './theme';
import { moneyFace, Txt } from './type';

export type { InputHandle } from './list';
type FieldProps = Omit<
  TextInputProps,
  'style' | 'onChange' | 'accessibilityLabel'
> & {
  label: string;
  /** Words under it, before anything is wrong. */
  hint?: string;
  problem?: string | null;
  /** Fixed words in front of what is typed: "@", "usetipme.xyz/". */
  lead?: string;
  /** How many characters are left, once it's worth knowing. */
  room?: number;
  digits?: boolean;
  ref?: Ref<InputHandle>;
};

/** One thing to fill in: its name inside the box, help below, and what's wrong in words. */
export function Field({ hint, problem, ...rest }: FieldProps) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <ListField
        {...rest}
        wrong={Boolean(problem)}
        accessibilityHint={problem ?? hint}
      />
      {problem ? (
        <Problem>{problem}</Problem>
      ) : (
        hint && (
          <Txt kind="small" color={t.cardQuiet} style={styles.hint}>
            {words(hint)}
          </Txt>
        )
      )}
    </View>
  );
}

/** The amount: one large figure in a box, its ₦ always there. */
export function AmountField({
  label,
  problem,
  ref,
  ...rest
}: Omit<TextInputProps, 'style'> & {
  label: string;
  problem?: string | null;
  ref?: Ref<InputHandle>;
}) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  const look = problem ? t.bad : focused ? t.link : t.edge;
  return (
    <View>
      <View
        style={[styles.box, { borderColor: look, backgroundColor: t.high }]}
      >
        <Txt
          weight={600}
          color={problem ? t.bad : focused ? t.link : t.cardQuiet}
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={styles.name}
        >
          {label}
        </Txt>
        <View style={styles.line}>
          <Txt
            color={rest.value ? t.ink : t.cardQuiet}
            style={styles.figure}
            maxFontSizeMultiplier={1.2}
          >
            ₦
          </Txt>
          <TextInput
            ref={ref}
            accessibilityLabel={label}
            keyboardType="number-pad"
            inputMode="numeric"
            placeholder="0"
            placeholderTextColor={t.cardQuiet}
            selectionColor={`${t.link}66`}
            cursorColor={t.link}
            maxFontSizeMultiplier={1.2}
            {...rest}
            onFocus={(event) => {
              setFocused(true);
              rest.onFocus?.(event);
            }}
            onBlur={(event) => {
              setFocused(false);
              rest.onBlur?.(event);
            }}
            style={[styles.figure, styles.typed, { color: t.ink }]}
          />
        </View>
      </View>
      <Problem>{problem}</Problem>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: 12 },
  hint: { marginTop: 6, marginHorizontal: 16 },
  box: {
    borderRadius: RADIUS.card,
    borderWidth: 2,
    paddingTop: 10,
    paddingBottom: 6,
    paddingHorizontal: 14,
  },
  name: { fontSize: 12, lineHeight: 16 },
  line: { flexDirection: 'row', alignItems: 'center' },
  figure: {
    ...moneyFace(700),
    fontSize: 45,
    lineHeight: 56,
    letterSpacing: -0.9,
  },
  typed: { flex: 1, minWidth: 0, padding: 0, height: 56 },
});
