import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { PulledContext } from './held';
import { Icon, type IconName } from './icon';
import { Sentence, useSpoken } from './money';
import { buzz, IconButton, Press } from './press';
import { Switched } from './switch';
import { InGroup, useSpaceTo } from './spaced';
import { RADIUS, TAP, useBigWords, useTheme } from './theme';
import { FONT, moneyFace, Txt } from './type';

// Android's lists: rows that belong together are one group with thin gaps between them, round at both ends. A row
// says where it leads by what it says; there is no arrow. A box to type in stands among them on its own.

/** Words that may name an amount: hidden with the rest. */
const words = (inside: ReactNode) =>
  typeof inside === 'string' ? <Sentence text={inside} /> : inside;

/** Where an iPhone's hairline would start. Android's rows have none. */
export type Inset = 'words' | 'icon' | 'face';

/** How a row stands in its group: a box to type in has no ground under it, and more room around it. */
const Cell = createContext<((bare: boolean) => void) | null>(null);
/** The words under a group say what is wrong, and they can only be about the one box in it. */
const Blamed = createContext(false);

/** For a row that draws its own ground. */
export function useBare(): void {
  const say = useContext(Cell);
  useLayoutEffect(() => {
    say?.(true);
    return () => say?.(false);
  }, [say]);
}

/** One row's ground: round where the group begins and where it ends, and beside a box. */
export function Line({
  first,
  last,
  before = false,
  after = false,
  onBare,
  testID,
  children,
  style,
}: {
  first: boolean;
  last: boolean;
  /** The one before it, or after it, is a box. */
  before?: boolean;
  after?: boolean;
  onBare?: (bare: boolean) => void;
  testID?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const [bare, setBare] = useState(false);
  const told = useRef(onBare);
  useLayoutEffect(() => {
    told.current = onBare;
  });
  const stands = useCallback((is: boolean) => {
    setBare(is);
    told.current?.(is);
  }, []);
  return (
    <View
      testID={testID}
      style={[
        bare
          ? null
          : [
              styles.cell,
              { backgroundColor: t.card },
              first || before ? styles.first : null,
              last || after ? styles.last : null,
            ],
        last ? null : bare || after ? styles.apart : styles.gap,
        style,
      ]}
    >
      <Cell value={stands}>{children}</Cell>
    </View>
  );
}

/** One row of a group that is drawn a row at a time, for a long list. */
export const LongRow = ({
  first,
  last,
  children,
}: {
  first: boolean;
  last: boolean;
  inset?: Inset;
  plain?: boolean;
  children: ReactNode;
}) => (
  <Line first={first} last={last}>
    {children}
  </Line>
);

/** Rows that belong together. */
export function Group({
  children,
  style,
  testID,
}: {
  children: ReactNode;
  inset?: Inset;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const rows = Children.toArray(children);
  /** Which of them are boxes. */
  const [boxed, setBoxed] = useState<readonly number[]>([]);
  if (rows.length === 0) return null;
  return (
    <View testID={testID} style={style}>
      {rows.map((row, i) => (
        <Line
          key={(row as { key?: string }).key ?? i}
          first={i === 0}
          last={i === rows.length - 1}
          before={boxed.includes(i - 1)}
          after={boxed.includes(i + 1)}
          onBare={(bare) =>
            setBoxed((now) =>
              bare === now.includes(i)
                ? now
                : bare
                  ? [...now, i]
                  : now.filter((one) => one !== i),
            )
          }
          testID={`line ${i}`}
        >
          {row}
        </Line>
      ))}
    </View>
  );
}

/**
 * A list with what it is above it, small and quiet. `onHeading`: "See all" at its right. `foot`: a sentence
 * under it.
 */
export function Section({
  heading,
  name,
  end,
  onHeading,
  more = 'See all',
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
  const over = heading ?? name;
  const marginBottom = useSpaceTo(24);
  return (
    <View style={{ marginBottom }} testID={testID}>
      {over && (
        <View style={styles.name}>
          <Txt
            kind="card"
            color={t.cardQuiet}
            accessibilityRole="header"
            style={styles.shrink}
          >
            {over}
          </Txt>
          {onHeading ? (
            <Press
              onPress={onHeading}
              accessibilityLabel={`${more}, ${over}`}
              ripple={t.link}
              style={styles.see}
            >
              <Txt kind="card" color={t.link}>
                {more}
              </Txt>
            </Press>
          ) : typeof end === 'string' ? (
            <Txt kind="card" color={t.cardQuiet}>
              {words(end)}
            </Txt>
          ) : (
            end
          )}
        </View>
      )}
      <InGroup value>
        {bare ? (
          children
        ) : (
          <Blamed value={Boolean(bad && foot) && boxes(children) === 1}>
            <Group inset={inset}>{children}</Group>
          </Blamed>
        )}
      </InGroup>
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

const boxes = (children: ReactNode) =>
  Children.toArray(children).filter(
    (row) => isValidElement(row) && row.type === ListField,
  ).length;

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
  /** An icon that says what kind of thing it is. */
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
  /** An iPhone's arrow. */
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
  /** On a tablet: what it leads to is open beside the list. */
  open?: boolean;
}) {
  const t = useTheme();
  const big = useBigWords();
  // Around it may be a menu that opens at a touch: the whole of that is one button.
  const pulled = useContext(PulledContext);
  const goes = Boolean(href ?? onPress);
  const quiet = open ? t.chosenQuiet : t.cardQuiet;
  const color =
    ink === 'link'
      ? t.link
      : ink === 'bad'
        ? t.bad
        : ink === 'quiet' || disabled
          ? t.cardQuiet
          : open
            ? t.lilacInk
            : t.cardInk;
  const worth =
    value === undefined || value === null || value === '' ? null : (
      <Txt
        kind={strong ? 'body' : 'small'}
        weight={strong ? 600 : undefined}
        color={strong ? (open ? t.lilacInk : t.cardInk) : quiet}
        style={big ? null : styles.value}
      >
        {words(value)}
      </Txt>
    );
  const inside = (
    <View
      style={[
        styles.row,
        roomy ? styles.roomy : null,
        open ? { backgroundColor: t.chosen } : null,
      ]}
    >
      {icon && (
        <Icon
          name={icon}
          color={ink === 'bad' ? t.bad : ink === 'link' ? t.link : quiet}
          size={24}
        />
      )}
      {before}
      <View style={styles.words}>
        <Txt color={color} center={center} weight={600}>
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
    </View>
  );
  return goes ? (
    <Press
      href={disabled || busy ? undefined : href}
      onPress={busy ? undefined : onPress}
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
    <View
      testID={testID}
      accessible={!pulled}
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

/** A switch with its words: the whole row turns it. */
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
    <Press
      accessibilityRole="switch"
      accessibilityLabel={spoken(small ? `${label}. ${small}` : label)}
      accessibilityState={{ checked: value, busy, disabled }}
      disabled={disabled || busy}
      onPress={() => {
        buzz.step();
        onChange(!value);
      }}
      style={styles.row}
    >
      <View style={styles.words}>
        <Txt weight={600} color={disabled ? t.cardQuiet : t.cardInk}>
          {words(label)}
        </Txt>
        {small ? (
          <Txt kind="small" color={t.cardQuiet}>
            {words(small)}
          </Txt>
        ) : null}
      </View>
      <Switched on={value} off={disabled} />
    </Press>
  );
}

/** Google's round for one of several. */
export function Round({ on }: { on: boolean }) {
  const t = useTheme();
  return (
    <View
      testID="round"
      style={[styles.round, { borderColor: on ? t.link : t.cardQuiet }]}
    >
      {on && <View style={[styles.roundIn, { backgroundColor: t.link }]} />}
    </View>
  );
}

/** One of several, its round filled. */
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
    disabled?: boolean;
  }[];
  value: T | null;
  onChange: (next: T) => void;
  name?: string;
  foot?: ReactNode;
}) {
  const spoken = useSpoken();
  return (
    <Section name={name} foot={foot}>
      {options.map((option) => (
        <ListRow
          key={option.id}
          title={option.label}
          small={option.small}
          before={<Round on={option.id === value} />}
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
        />
      ))}
    </Section>
  );
}

export type InputHandle = ComponentRef<typeof TextInput>;
/** Something to fill in: a box with its name small inside it, and a cross to empty it. */
export function ListField({
  label,
  says,
  lead,
  hideLabel: _hidden,
  digits = false,
  right: _,
  ref,
  onFocus,
  onBlur,
  multiline,
  room,
  end,
  wrong: said,
  ...rest
}: Omit<TextInputProps, 'style' | 'accessibilityLabel'> & {
  label: string;
  /** Read out in its place, where a page has several of the same name. */
  says?: string;
  /** Fixed words in front of what is typed: "usetipme.xyz/@". */
  lead?: string;
  /** An iPhone leaves it out where the page has said it. A box here always has its name. */
  hideLabel?: boolean;
  digits?: boolean;
  /** An iPhone writes it at the right. */
  right?: boolean;
  /** How many characters are left, once it's worth knowing. */
  room?: number;
  end?: ReactNode;
  /** What is typed can't be used: the box is red. Said for it by its group when it is the only one there. */
  wrong?: boolean;
  ref?: Ref<InputHandle>;
}) {
  useBare();
  const t = useTheme();
  const blamed = useContext(Blamed);
  const wrong = said ?? blamed;
  const [focused, setFocused] = useState(false);
  const look = wrong ? t.bad : focused ? t.link : t.edge;
  const clears =
    focused &&
    !multiline &&
    !end &&
    rest.editable !== false &&
    Boolean(rest.value) &&
    rest.onChangeText;
  return (
    <View
      testID={`box ${label}`}
      style={[
        styles.box,
        { borderColor: look },
        focused || wrong ? styles.boxOn : null,
        rest.editable === false ? { opacity: 0.6 } : null,
      ]}
    >
      <View style={styles.boxWords}>
        <Txt
          weight={600}
          color={wrong ? t.bad : focused ? t.link : t.cardQuiet}
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={styles.boxName}
        >
          {label}
        </Txt>
        <View style={styles.typed}>
          {lead && (
            <Txt weight={600} color={t.cardQuiet} style={styles.lead}>
              {lead}
            </Txt>
          )}
          <TextInput
            ref={ref}
            accessibilityLabel={says ?? label}
            placeholderTextColor={t.cardQuiet}
            selectionColor={`${t.link}66`}
            cursorColor={t.link}
            maxFontSizeMultiplier={2}
            multiline={multiline}
            {...rest}
            // Where it only says the name again.
            placeholder={
              rest.placeholder === label ? undefined : rest.placeholder
            }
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
              multiline ? styles.many : null,
            ]}
          />
        </View>
        {room !== undefined && (focused || multiline) && (
          <Txt color={t.cardQuiet} style={[styles.boxName, styles.room]}>
            {`${room} left`}
          </Txt>
        )}
      </View>
      {end}
      {clears && (
        <View style={styles.clear}>
          <IconButton
            icon="x"
            label={`Clear ${label}`}
            color={t.cardQuiet}
            onPress={() => clears('')}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cell: { borderRadius: 4, overflow: 'hidden' },
  first: {
    borderTopLeftRadius: RADIUS.card,
    borderTopRightRadius: RADIUS.card,
  },
  last: {
    borderBottomLeftRadius: RADIUS.card,
    borderBottomRightRadius: RADIUS.card,
  },
  gap: { marginBottom: 2 },
  apart: { marginBottom: 12 },
  shrink: { flexShrink: 1 },
  name: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
    paddingBottom: 8,
  },
  see: {
    minHeight: TAP,
    justifyContent: 'center',
    paddingHorizontal: 12,
    marginVertical: -14,
    marginRight: -12,
    borderRadius: RADIUS.full,
  },
  foot: { marginTop: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: 56,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  roomy: { minHeight: 88 },
  words: { flex: 1, minWidth: 0 },
  value: { flexShrink: 1, maxWidth: '60%', textAlign: 'right' },
  round: {
    width: 20,
    height: 20,
    margin: 2,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundIn: { width: 10, height: 10, borderRadius: 5 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: RADIUS.field,
  },
  // Thicker without moving what is in it.
  boxOn: { borderWidth: 2, paddingVertical: 7, paddingHorizontal: 15 },
  boxWords: { flex: 1, minWidth: 0 },
  boxName: { fontSize: 12, lineHeight: 16 },
  typed: { flexDirection: 'row', alignItems: 'center' },
  lead: { flexShrink: 0 },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 28,
    padding: 0,
    fontFamily: FONT[600],
    fontSize: 16,
    letterSpacing: 0,
  },
  digits: { ...moneyFace(600), letterSpacing: 3 },
  many: { minHeight: 76, textAlignVertical: 'top', lineHeight: 23 },
  room: { alignSelf: 'flex-end' },
  clear: { marginRight: -12, marginVertical: -4 },
});
