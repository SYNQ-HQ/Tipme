import { useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Icon, type IconName } from './icon';
import { Problem, words } from './parts';
import { BRAND, RADIUS, useTheme } from './theme';
import { FONT, MONEY_FONT, Txt } from './type';

export type InputHandle = ComponentRef<typeof TextInput>;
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
  /** What the server or phone calls a wrong value: outlined in red too. */
  ref?: Ref<InputHandle>;
};

/** One thing to fill in: its name above, help below, and what's wrong in words. */
export function Field({
  label,
  hint,
  problem,
  lead,
  room,
  digits,
  ref,
  multiline,
  onFocus,
  onBlur,
  ...rest
}: FieldProps) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  const dark = t.look === 'dark';
  const ink = dark ? BRAND.white : BRAND.black;
  const edge = problem
    ? dark
      ? '#ff9b93'
      : '#b3261e'
    : focused
      ? dark
        ? BRAND.pale
        : BRAND.purple
      : '#8b8596';
  return (
    <View style={styles.field}>
      <Txt kind="small" weight={600} color={t.sheetInk}>
        {label}
      </Txt>
      <View
        style={[
          styles.box,
          {
            borderColor: edge,
            backgroundColor: dark ? BRAND.black : BRAND.white,
          },
          focused ? { borderWidth: 2.5, paddingHorizontal: 14 } : null,
          multiline ? styles.tall : null,
          rest.editable === false ? { opacity: 0.6 } : null,
        ]}
      >
        {lead && (
          <Txt weight={600} color={t.sheetQuiet} style={{ fontSize: 17 }}>
            {lead}
          </Txt>
        )}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={problem ?? hint}
          placeholderTextColor={t.sheetQuiet}
          selectionColor={dark ? BRAND.pale : BRAND.purple}
          keyboardAppearance={dark ? 'dark' : 'light'}
          maxFontSizeMultiplier={1.6}
          multiline={multiline}
          {...rest}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            { color: ink },
            digits ? styles.digits : null,
            multiline ? styles.many : null,
          ]}
        />
      </View>
      {problem ? (
        <Problem>{problem}</Problem>
      ) : (
        (hint || room !== undefined) && (
          <View style={styles.under}>
            <Txt kind="tiny" color={t.sheetQuiet} style={styles.hint}>
              {words(hint ?? '')}
            </Txt>
            {room !== undefined && (
              <Txt kind="tiny" color={t.sheetQuiet}>
                {`${room} left`}
              </Txt>
            )}
          </View>
        )
      )}
    </View>
  );
}

/** A search over a list on a black card. */
export function Search({
  label,
  ...rest
}: Omit<TextInputProps, 'style'> & { label: string; icon?: IconName }) {
  const t = useTheme();
  return (
    <View style={styles.search}>
      <SearchGlass color={t.cardInk} />
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={t.cardQuiet}
        selectionColor={BRAND.pale}
        keyboardAppearance="dark"
        returnKeyType="search"
        clearButtonMode="while-editing"
        autoCapitalize="none"
        autoCorrect={false}
        maxFontSizeMultiplier={1.6}
        {...rest}
        style={[styles.input, { color: t.cardInk }]}
      />
    </View>
  );
}
const SearchGlass = ({ color }: { color: string }) => (
  <Icon name="search" color={color} size={18} />
);

/** The amount: one large figure on a line, its ₦ always there. */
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
  const line = focused
    ? t.look === 'dark'
      ? BRAND.pale
      : BRAND.purple
    : t.sheetInk;
  return (
    <View>
      <View
        style={[styles.amount, styles.amountBox, { borderBottomColor: line }]}
      >
        <Txt
          color={rest.value ? t.sheetInk : t.sheetQuiet}
          style={styles.amountText}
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
          placeholderTextColor={t.sheetQuiet}
          selectionColor={BRAND.purple}
          keyboardAppearance={t.look === 'dark' ? 'dark' : 'light'}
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
          style={[styles.amountText, styles.grow, { color: t.sheetInk }]}
        />
      </View>
      <Problem>{problem}</Problem>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: 16, gap: 6 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    paddingHorizontal: 15,
    borderWidth: 1.5,
    borderRadius: RADIUS.field,
    borderCurve: 'continuous',
  },
  tall: { alignItems: 'flex-start', paddingVertical: 12, minHeight: 104 },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    padding: 0,
    fontFamily: FONT[600],
    fontSize: 17,
    // Said, because iOS hands a field on with the spacing it had before.
    letterSpacing: 0,
  },
  many: { minHeight: 78, textAlignVertical: 'top' },
  digits: { fontFamily: MONEY_FONT[600], fontSize: 24, letterSpacing: 9 },
  under: { flexDirection: 'row', gap: 12, justifyContent: 'space-between' },
  hint: { flex: 1 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: RADIUS.full,
    backgroundColor: '#ffffff1c',
  },
  amount: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 2,
    marginTop: 2,
    marginBottom: 6,
  },
  amountText: {
    fontFamily: MONEY_FONT[700],
    fontSize: 44,
    // The font's own line in both, or the sign sits off the figure's line.
    lineHeight: undefined,
    letterSpacing: -2.2,
    padding: 0,
  },
  amountBox: { minHeight: 62 },
  grow: { flex: 1, minWidth: 0 },
});
