import {
  Children,
  useState,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from 'react';
import {
  Pressable,
  StyleSheet,
  Switch,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { Icon, type IconName } from './icon';
import { Sentence, useSpoken } from './money';
import { buzz, Press } from './press';
import { BRAND, RADIUS, TAP, useBigWords, useTheme } from './theme';
import { Txt } from './type';

// The iPhone's lists: rounded groups on the ground, a hairline between rows that starts where the words do, a
// quiet name above and a quiet sentence below. Everything on a page or in a sheet that isn't money or a
// picture is one of these.

/** Words that may name an amount: hidden with the rest. */
const words = (inside: ReactNode) =>
  typeof inside === 'string' ? <Sentence text={inside} /> : inside;

/** Where the hairline starts: at the words, after an icon, or after a face. */
const INSET = { words: 16, icon: 60, face: 68 } as const;
export type Inset = keyof typeof INSET;

/** The white (or dark grey) rounded ground of a list. */
export function Group({
  children,
  inset = 'words',
  style,
  testID,
}: {
  children: ReactNode;
  inset?: Inset;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const t = useTheme();
  const rows = Children.toArray(children);
  if (rows.length === 0) return null;
  return (
    <View
      testID={testID}
      style={[styles.group, { backgroundColor: t.card }, style]}
    >
      {rows.map((row, i) => (
        <View key={(row as { key?: string }).key ?? i}>
          {i > 0 && (
            <View
              style={[
                styles.line,
                { left: INSET[inset], backgroundColor: t.cardLine },
              ]}
            />
          )}
          {row}
        </View>
      ))}
    </View>
  );
}

/** One row of a group that is drawn a row at a time, for a long list. */
export function LongRow({
  first,
  last,
  inset = 'words',
  plain = false,
  children,
}: {
  first: boolean;
  last: boolean;
  inset?: Inset;
  /** No line over it: it is the one open beside the list. */
  plain?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View
      style={[
        styles.long,
        { backgroundColor: t.card },
        first ? styles.first : null,
        last ? styles.last : null,
      ]}
    >
      {children}
      {!first && !plain && (
        <View
          pointerEvents="none"
          style={[
            styles.line,
            { left: INSET[inset], backgroundColor: t.cardLine },
          ]}
        />
      )}
    </View>
  );
}

/**
 * A list with what it is above it: `heading` large, for a part of a page (pressing it shows them all), or
 * `name` quiet, for one of several alike; `end` stands at the right of either.
 */
export function Section({
  heading,
  name,
  end,
  onHeading,
  foot,
  bad = false,
  good = false,
  children,
  inset,
  bare = false,
  testID,
}: {
  heading?: string;
  name?: string;
  end?: ReactNode;
  onHeading?: () => void;
  /** Android: what `onHeading` opens, when it isn't all of the same. */
  more?: string;
  /** A sentence under it. */
  foot?: ReactNode;
  /** The sentence says what went wrong. */
  bad?: boolean;
  /** The sentence says something is right. */
  good?: boolean;
  children?: ReactNode;
  inset?: Inset;
  /** No ground of its own: a chart, a card. */
  bare?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <View style={styles.section} testID={testID}>
      {heading && (
        <View style={styles.headingLine}>
          {onHeading ? (
            <Pressable
              onPress={onHeading}
              accessibilityRole="button"
              accessibilityLabel={heading}
              style={({ pressed }) => [
                styles.heading,
                pressed ? { opacity: 0.5 } : null,
              ]}
            >
              <Txt kind="card" color={t.ink}>
                {heading}
              </Txt>
              <Icon name="chev" color={t.cardQuiet} size={14} width={3} />
            </Pressable>
          ) : (
            <Txt
              kind="card"
              color={t.ink}
              accessibilityRole="header"
              style={styles.headingWords}
            >
              {heading}
            </Txt>
          )}
          {end}
        </View>
      )}
      {name && (
        <View style={styles.name}>
          <Txt weight={600} color={t.cardQuiet} accessibilityRole="header">
            {name}
          </Txt>
          {typeof end === 'string' ? (
            <Txt weight={600} color={t.cardQuiet}>
              {words(end)}
            </Txt>
          ) : (
            end
          )}
        </View>
      )}
      {bare ? children : <Group inset={inset}>{children}</Group>}
      {foot ? (
        <Txt
          kind="tiny"
          color={bad ? t.bad : good ? t.good : t.cardQuiet}
          accessibilityLiveRegion={
            bad ? 'assertive' : good ? 'polite' : undefined
          }
          style={styles.foot}
        >
          {words(foot)}
        </Txt>
      ) : null}
    </View>
  );
}

/** One row. It leads somewhere, does something, or only says something. */
export function ListRow({
  title,
  small,
  lines,
  icon,
  before,
  value,
  strong = false,
  end,
  href,
  onPress,
  chev,
  ink,
  center = false,
  roomy = false,
  label,
  selected,
  role,
  disabled,
  busy,
  acts,
  testID,
  open = false,
}: {
  title: ReactNode;
  small?: ReactNode;
  /** How many lines the small words may take. */
  lines?: number;
  /** A purple icon that says what kind of thing it is. */
  icon?: IconName;
  /** A face, a tick, a picture. */
  before?: ReactNode;
  /** At the right: what it is set to, or an amount. */
  value?: ReactNode;
  /** The value is what the row is about: as dark as the words. */
  strong?: boolean;
  end?: ReactNode;
  href?: string;
  onPress?: () => void;
  /** The arrow. On when the row leads somewhere (`href`). */
  chev?: boolean;
  /** The words in another colour: something to do (`link`), or something that can't be undone (`bad`). */
  ink?: 'link' | 'bad' | 'quiet';
  center?: boolean;
  /** One of two ways on: taller, its words heavier. */
  roomy?: boolean;
  /** The whole row in words, for a screen reader. */
  label?: string;
  selected?: boolean;
  role?: 'button' | 'radio' | 'checkbox' | 'link' | 'menuitem';
  disabled?: boolean;
  busy?: boolean;
  /** What a finger does to the row (dragging, swiping), for someone who can't see it. */
  acts?: readonly { name: string; label: string; onPress: () => void }[];
  testID?: string;
  /** On an iPad: what it leads to is open beside the list. */
  open?: boolean;
}) {
  const t = useTheme();
  const big = useBigWords();
  const goes = Boolean(href ?? onPress);
  const quiet = open ? t.chosenQuiet : t.cardQuiet;
  const color =
    ink === 'link'
      ? t.link
      : ink === 'bad'
        ? t.bad
        : ink === 'quiet' || disabled
          ? t.cardQuiet
          : t.cardInk;
  const worth =
    value === undefined || value === null || value === '' ? null : (
      <Txt color={strong ? t.cardInk : quiet} style={big ? null : styles.value}>
        {words(value)}
      </Txt>
    );
  const inside = (
    <View
      style={[
        styles.row,
        roomy ? styles.roomy : null,
        open ? [styles.open, { backgroundColor: t.chosen }] : null,
      ]}
    >
      {icon && (
        <View style={styles.icon}>
          <Icon name={icon} color={t.link} size={22} />
        </View>
      )}
      {before}
      <View style={styles.words}>
        <Txt color={color} center={center} weight={roomy ? 600 : undefined}>
          {words(title)}
        </Txt>
        {small ? (
          <Txt kind="small" color={quiet} numberOfLines={lines}>
            {words(small)}
          </Txt>
        ) : null}
        {big && worth}
      </View>
      {!big && worth}
      {end}
      {(chev ?? Boolean(href)) && (
        <View style={styles.chev}>
          <Icon name="chev" color={quiet} size={13} width={3} />
        </View>
      )}
    </View>
  );
  return goes ? (
    <Press
      href={disabled || busy ? undefined : href}
      onPress={busy ? undefined : onPress}
      give={0.99}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{
        disabled,
        busy,
        ...(open ? { selected: true } : {}),
        ...(role === 'radio' || role === 'checkbox'
          ? { checked: selected ?? false }
          : selected === undefined
            ? {}
            : { selected }),
      }}
      disabled={disabled}
      accessibilityActions={acts?.map(({ name, label }) => ({ name, label }))}
      onAccessibilityAction={({ nativeEvent }) =>
        acts?.find(({ name }) => name === nativeEvent.actionName)?.onPress()
      }
      testID={testID}
    >
      {inside}
    </Press>
  ) : (
    // Around it may be a menu, which opens at a touch: then it is a button all the same.
    <View
      testID={testID}
      accessible
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={role && { disabled, busy }}
    >
      {inside}
    </View>
  );
}

/** What it is, and its value. */
export const ValueRow = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => <ListRow title={label} value={children} />;

/** The phone's own switch, with its words. */
export function ListSwitch({
  label,
  small,
  value,
  onChange,
  busy = false,
  disabled = false,
}: {
  label: string;
  small?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const t = useTheme();
  const spoken = useSpoken();
  return (
    <View style={styles.row}>
      <View
        style={styles.words}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Txt color={disabled ? t.cardQuiet : t.cardInk}>{words(label)}</Txt>
        {small ? (
          <Txt kind="small" color={t.cardQuiet}>
            {words(small)}
          </Txt>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={spoken(small ? `${label}. ${small}` : label)}
        accessibilityState={{ checked: value, busy, disabled }}
        value={value}
        disabled={disabled || busy}
        trackColor={{ true: BRAND.purple }}
        onValueChange={(next) => {
          buzz.step();
          onChange(next);
        }}
      />
    </View>
  );
}

/** One of several, ticked. */
export function ListPick<T extends string>({
  options,
  value,
  onChange,
  name,
  foot,
}: {
  options: readonly {
    id: T;
    label: string;
    small?: string;
    before?: ReactNode;
    disabled?: boolean;
  }[];
  value: T | null;
  onChange: (next: T) => void;
  name?: string;
  foot?: ReactNode;
}) {
  const t = useTheme();
  const spoken = useSpoken();
  return (
    <Section name={name} foot={foot}>
      {options.map((option) => (
        <ListRow
          key={option.id}
          title={option.label}
          small={option.small}
          before={option.before}
          role="radio"
          selected={option.id === value}
          disabled={option.disabled}
          label={spoken(
            option.small ? `${option.label}. ${option.small}` : option.label,
          )}
          onPress={() => {
            if (option.id !== value) buzz.step();
            onChange(option.id);
          }}
          end={
            <View style={option.id === value ? null : styles.unseen}>
              <Icon name="check" color={t.link} size={17} width={3} />
            </View>
          }
        />
      ))}
    </Section>
  );
}

export type InputHandle = ComponentRef<typeof TextInput>;
/** Something to fill in: its name at the left, what's typed at the right, and a cross to empty it. */
export function ListField({
  label,
  says,
  lead,
  hideLabel = false,
  wrong: _,
  digits = false,
  right = false,
  ref,
  onFocus,
  onBlur,
  multiline,
  room,
  end,
  ...rest
}: Omit<TextInputProps, 'style' | 'accessibilityLabel'> & {
  label: string;
  /** Read out in its place, where a page has several of the same name. */
  says?: string;
  /** Fixed words in front of what is typed: "usetipme.xyz/@". */
  lead?: string;
  hideLabel?: boolean;
  /** Android's box is red while what is in it can't be used. */
  wrong?: boolean;
  digits?: boolean;
  /** What is typed stands at the right, as an amount does. */
  right?: boolean;
  /** How many characters are left, once it's worth knowing. */
  room?: number;
  end?: ReactNode;
  ref?: Ref<InputHandle>;
}) {
  const t = useTheme();
  const big = useBigWords();
  const [focused, setFocused] = useState(false);
  const below = big || multiline;
  return (
    <View
      style={[
        styles.row,
        below ? styles.below : null,
        rest.editable === false ? { opacity: 0.5 } : null,
      ]}
    >
      {!hideLabel && (
        <Txt
          color={t.cardInk}
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          {label}
        </Txt>
      )}
      <View style={[styles.typed, below ? styles.typedBelow : null]}>
        {lead && <Txt color={t.cardQuiet}>{lead}</Txt>}
        <TextInput
          ref={ref}
          accessibilityLabel={says ?? label}
          placeholderTextColor={t.cardQuiet}
          selectionColor={t.link}
          keyboardAppearance={t.dark ? 'dark' : 'light'}
          clearButtonMode={multiline ? 'never' : 'while-editing'}
          maxFontSizeMultiplier={2.1}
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
            { color: t.cardInk },
            digits ? styles.digits : null,
            right && !big ? styles.right : null,
            multiline ? styles.many : null,
          ]}
        />
        {end}
      </View>
      {room !== undefined && focused && (
        <Txt kind="tiny" color={t.cardQuiet} style={styles.room}>
          {`${room} left`}
        </Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  long: { overflow: 'hidden', borderCurve: 'continuous' },
  first: {
    borderTopLeftRadius: RADIUS.card,
    borderTopRightRadius: RADIUS.card,
  },
  last: {
    borderBottomLeftRadius: RADIUS.card,
    borderBottomRightRadius: RADIUS.card,
  },
  open: { borderRadius: 22, borderCurve: 'continuous' },
  group: {
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  line: {
    position: 'absolute',
    top: 0,
    right: 16,
    height: StyleSheet.hairlineWidth,
    zIndex: 1,
  },
  section: { marginBottom: 16 },
  headingLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginHorizontal: 4,
    minHeight: TAP,
    marginBottom: 4,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: TAP,
    flexShrink: 1,
  },
  headingWords: { flexShrink: 1 },
  name: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
    marginHorizontal: 16,
    paddingVertical: 8,
  },
  foot: { marginTop: 7, marginHorizontal: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  roomy: { minHeight: 84 },
  icon: { width: 32, alignItems: 'center' },
  words: { flex: 1, minWidth: 0, gap: 1 },
  value: { flexShrink: 1, maxWidth: '60%', textAlign: 'right' },
  chev: { marginLeft: -4, opacity: 0.75 },
  unseen: { opacity: 0 },
  below: { flexDirection: 'column', alignItems: 'stretch', gap: 4 },
  typed: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  typedBelow: { flex: 0 },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 32,
    padding: 0,
    fontSize: 17,
    letterSpacing: 0,
  },
  digits: { fontVariant: ['tabular-nums'], letterSpacing: 4 },
  right: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  many: { minHeight: 76, textAlignVertical: 'top', lineHeight: 22 },
  room: { alignSelf: 'flex-end' },
});
