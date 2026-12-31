import { useContext, useEffect, useState, type ReactNode } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import type { TagTone } from '@/lib/redesign-tips';
import { Avatar } from './avatar';
import { Icon, type IconName } from './icon';
import { ListRow, ListSwitch, Round } from './list';
import { Sentence, useSpoken } from './money';
import { Button, buzz, Press } from './press';
import { InGroup, Spaced, useSpaceTo } from './spaced';
import { GAP, RADIUS, TAP, useBigWords, useTheme } from './theme';
import { Txt } from './type';

// The small pieces every screen uses, as Android draws them (parts.ios.tsx is the iPhone's).
export type On = 'card' | 'sheet';
export function useInk(_on: On) {
  const t = useTheme();
  return {
    ink: t.cardInk,
    quiet: t.cardQuiet,
    line: t.cardLine,
    link: t.link,
    tile: t.tile,
  };
}

/** Words that may name an amount: hidden with the rest. */
export const words = (inside: ReactNode) =>
  typeof inside === 'string' ? <Sentence text={inside} /> : inside;

/** A rounded group, its name above it. */
export function Card({
  title,
  link,
  children,
  style,
  label,
  testID,
}: {
  title?: string;
  /** Beside the name: somewhere with more of this, or something to do about it. */
  link?: { label: string; href?: string; onPress?: () => void };
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  label?: string;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <View testID={testID} accessibilityLabel={label}>
      {title && (
        <View style={styles.cardTop}>
          <Txt
            kind="card"
            color={t.cardQuiet}
            accessibilityRole="header"
            style={styles.shrink}
          >
            {title}
          </Txt>
          {link && (
            <Press
              href={link.href}
              onPress={link.onPress}
              accessibilityLabel={`${link.label}, ${title}`}
              ripple={t.link}
              style={styles.cardLink}
            >
              <Txt kind="card" color={t.link}>
                {link.label}
              </Txt>
            </Press>
          )}
        </View>
      )}
      <View style={[styles.card, { backgroundColor: t.card }, style]}>
        {children}
      </View>
    </View>
  );
}

export function Panel({
  title,
  children,
  style,
  testID,
}: {
  title?: string;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  return (
    <Card title={title} style={style} testID={testID}>
      {children}
    </Card>
  );
}

/** One under the other: a phone has no room for two. */
export function Columns({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.stack, style]}>{children}</View>;
}
export const Stack = ({
  children,
  gap = GAP,
  style,
}: {
  children: ReactNode;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) => <View style={[{ gap }, style]}>{children}</View>;

/** The round letter or icon that stands for someone. */
export function Face({
  name,
  icon = 'person',
  size = 40,
}: {
  name?: string | null;
  icon?: IconName;
  size?: number;
}) {
  const t = useTheme();
  const first = Array.from((name ?? '').trim())[0]?.toUpperCase();
  return (
    <View
      style={[
        styles.face,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: t.face,
        },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {first ? (
        <Txt
          weight={700}
          color={t.faceInk}
          style={{ fontSize: size * 0.4, lineHeight: size * 0.6 }}
          maxFontSizeMultiplier={1}
        >
          {first}
        </Txt>
      ) : (
        <Icon name={icon} color={t.faceInk} size={size * 0.48} />
      )}
    </View>
  );
}

/** The large icon a page about one thing opens with; green once it is done. */
export function Mark({
  icon,
  good = false,
}: {
  icon: IconName;
  good?: boolean;
}) {
  const t = useTheme();
  return (
    <View
      testID={good ? 'mark-good' : undefined}
      style={[styles.mark, { backgroundColor: good ? t.good : t.fill }]}
    >
      <Icon
        name={icon}
        size={36}
        width={2.4}
        color={good ? t.goodInk : t.fillInk}
      />
    </View>
  );
}

/** Someone's own photo, or their letter until they add one. */
export const Photo = ({
  who,
  size,
}: {
  who: { name: string; avatarPath: string | null };
  size: number;
}) => (
  <Avatar who={who} size={size} letter={<Face name={who.name} size={size} />} />
);

/** One line inside a `Card`. A list of its own is a `Section` of `ListRow`s. */
export function Row({
  title,
  small,
  before,
  after,
  end,
  href,
  onPress,
  first = false,
  lines = 2,
  label,
  disabled,
  testID,
}: {
  title: ReactNode;
  small?: ReactNode;
  before?: ReactNode;
  /** Beside the title: the dot for something new. */
  after?: ReactNode;
  end?: ReactNode;
  href?: string;
  onPress?: () => void;
  on?: On;
  /** No line above it. */
  first?: boolean;
  lines?: number;
  label?: string;
  /** An iPhone's arrow. */
  chev?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  const under = useBigWords();
  const goes = Boolean(href ?? onPress);
  const inside = (
    <View style={styles.row}>
      {!first && (
        <View style={[styles.rowLine, { backgroundColor: t.ground }]} />
      )}
      {before}
      <View style={styles.rowWords}>
        <View style={styles.rowTitle}>
          <Txt
            weight={600}
            color={disabled ? t.cardQuiet : t.cardInk}
            style={styles.shrink}
          >
            {words(title)}
          </Txt>
          {after}
        </View>
        {small ? (
          <Txt kind="small" color={t.cardQuiet} numberOfLines={lines}>
            {words(small)}
          </Txt>
        ) : null}
        {end && under && <View style={styles.rowUnder}>{end}</View>}
      </View>
      {end && !under && <View style={styles.rowEnd}>{end}</View>}
    </View>
  );
  return (
    <View style={styles.bleed}>
      {goes ? (
        <Press
          href={href}
          onPress={onPress}
          accessibilityLabel={label}
          disabled={disabled}
          testID={testID}
        >
          {inside}
        </Press>
      ) : (
        <View testID={testID} accessible accessibilityLabel={label}>
          {inside}
        </View>
      )}
    </View>
  );
}

/** Something to fix, or something new. */
export function Dot({ label }: { label: string; color?: string }) {
  const t = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={[styles.dot, { backgroundColor: t.bad }]}
    />
  );
}

/** Where something stands, in words: red when it went wrong. */
export function Tag({
  tone,
  children,
}: {
  tone: TagTone;
  on?: On;
  children: string;
}) {
  const t = useTheme();
  return (
    <Txt
      kind="small"
      color={tone === 'bad' ? t.bad : tone === 'good' ? t.good : t.cardQuiet}
    >
      {children}
    </Txt>
  );
}

/** A setup step's circle: filled with a tick once done. */
export function Tick({ done }: { done: boolean }) {
  const t = useTheme();
  return done ? (
    <Icon name="done" color={t.good} size={24} />
  ) : (
    <View style={[styles.tick, { borderColor: t.cardQuiet }]} />
  );
}

/** What it is, and its value. */
export function Pair({
  label,
  children,
  first = false,
}: {
  label: string;
  children: ReactNode;
  on?: On;
  first?: boolean;
}) {
  const t = useTheme();
  const under = useBigWords();
  return (
    <View style={[styles.pair, under ? styles.pairUnder : null]} accessible>
      {!first && (
        <View style={[styles.pairLine, { backgroundColor: t.ground }]} />
      )}
      <Txt
        weight={600}
        color={t.cardInk}
        style={under ? null : styles.pairLabel}
      >
        {label}
      </Txt>
      <Txt
        kind="small"
        color={t.cardQuiet}
        style={under ? null : styles.pairValue}
      >
        {words(children)}
      </Txt>
    </View>
  );
}

/** How far money got, step by step: said in words too, never by colour alone. */
export function Steps({
  steps,
}: {
  steps: readonly {
    label: string;
    small: string;
    state: 'done' | 'next' | 'bad';
  }[];
  on?: On;
}) {
  const t = useTheme();
  const spoken = useSpoken();
  return (
    <View style={styles.steps}>
      {steps.map((step) => (
        <View
          key={step.label}
          style={styles.step}
          accessible
          accessibilityLabel={spoken(
            `${step.label}. ${step.state === 'done' ? 'Done. ' : step.state === 'next' ? 'Not yet. ' : ''}${step.small}`,
          )}
        >
          {step.state === 'next' ? (
            <View style={[styles.tick, { borderColor: t.cardQuiet }]} />
          ) : (
            <Icon
              name={step.state === 'bad' ? 'warn' : 'done'}
              color={step.state === 'bad' ? t.bad : t.link}
              size={24}
            />
          )}
          <View style={styles.grow}>
            <Txt
              weight={600}
              color={step.state === 'next' ? t.cardQuiet : t.cardInk}
            >
              {step.label}
            </Txt>
            {step.small ? (
              <Txt kind="small" color={t.cardQuiet}>
                {words(step.small)}
              </Txt>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** A grey block standing in for something still loading: it breathes, slowly, unless motion is reduced. */
export function Bone({
  height,
  width = '100%',
  on,
  round = false,
}: {
  height: number;
  width?: ViewStyle['width'];
  /** A button or a face, not a block. */
  round?: boolean;
  /** `purple`: on the top of Home. */
  on?: On | 'ground' | 'purple';
}) {
  const t = useTheme();
  const still = useReducedMotion();
  return (
    <Animated.View
      style={[
        {
          height,
          width,
          borderRadius: round ? height / 2 : Math.min(8, height / 2),
          backgroundColor: on === 'purple' ? '#ffffff33' : t.top,
        },
        !still &&
          ({
            animationName: { from: { opacity: 1 }, to: { opacity: 0.45 } },
            animationDuration: 1600,
            animationIterationCount: 'infinite',
            animationDirection: 'alternate',
            animationTimingFunction: 'ease-in-out',
          } as ViewStyle),
      ]}
    />
  );
}
/** Blocks standing in for a list; a screen reader hears `label` once. */
export const Bones = ({
  heights,
  label,
  on,
}: {
  heights: readonly number[];
  label: string;
  on?: On | 'ground';
}) => (
  <View
    accessible
    accessibilityLabel={label}
    accessibilityState={{ busy: true }}
    style={styles.bones}
  >
    {heights.map((height, i) => (
      <Bone key={i} height={height} on={on} />
    ))}
  </View>
);

/** The rows of a list still loading; it goes inside the list's own card. */
export const RowBones = ({
  rows,
  label,
  faces = false,
}: {
  rows: number;
  label: string;
  /** Each row starts with somebody's round picture. */
  faces?: boolean;
}) => (
  <View
    accessible
    accessibilityLabel={label}
    accessibilityState={{ busy: true }}
    style={styles.boneRows}
  >
    {Array.from({ length: rows }, (_, i) => (
      <View key={i} style={styles.boneRow}>
        {faces && <Bone height={40} width={40} round />}
        <View style={styles.boneWords}>
          <Bone height={14} width={i % 2 ? 90 : 110} round />
          <Bone height={10} width={70} round />
        </View>
        <Bone height={14} width={60} round />
      </View>
    ))}
  </View>
);

/** The middle of a page with nothing on it: a picture, what is so, and the one thing to do about it. */
export function Alone({
  icon,
  art,
  title,
  body,
  top = false,
  start = false,
  children,
}: {
  icon?: IconName;
  art?: ReactNode;
  title: string;
  body?: ReactNode;
  /** At the top of a page with more under it, not in the middle of an empty one. */
  top?: boolean;
  /** At the top too, and all the page is about: its words begin where the page's do. */
  start?: boolean;
  children?: ReactNode;
}) {
  const t = useTheme();
  if (start)
    return (
      <View style={styles.one} accessibilityLiveRegion="polite">
        {art ?? (icon && <Icon name={icon} color={t.link} size={40} />)}
        <Txt kind="title" color={t.ink} accessibilityRole="header">
          {words(title)}
        </Txt>
        {body ? <Txt color={t.cardQuiet}>{words(body)}</Txt> : null}
        {children}
      </View>
    );
  return (
    <View
      style={[styles.alone, top && styles.aloneTop]}
      accessibilityLiveRegion="polite"
    >
      {art ?? (icon && <Icon name={icon} color={t.cardQuiet} size={48} />)}
      <Txt
        kind="lead"
        color={t.ink}
        center
        accessibilityRole="header"
        style={styles.aloneTitle}
      >
        {words(title)}
      </Txt>
      {body ? (
        <Txt color={t.cardQuiet} center style={styles.aloneBody}>
          {words(body)}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

/** A read that failed with nothing to show: say so, try again, or tell us. */
export function LoadFailed({
  onRetry,
  title = 'That didn’t load',
  body = 'Your money is safe. Check your connection and try again.',
}: {
  onRetry: () => Promise<unknown>;
  title?: string;
  body?: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Alone icon="warn" title={title} body={body}>
      <Button
        label="Try again"
        busy={busy}
        style={styles.aloneButton}
        onPress={() => {
          setBusy(true);
          void onRetry().finally(() => setBusy(false));
        }}
      />
      <Button
        label="Tell us"
        kind="plain"
        href="/dashboard/help"
        style={styles.aloneButton}
      />
    </Alone>
  );
}

/** Nothing here yet: what will be, and the one thing to do about it. */
export function Empty({
  title,
  body,
  action,
  art,
}: {
  title: string;
  body?: string;
  action?: { label: string; href?: string; onPress?: () => void };
  art?: ReactNode;
}) {
  return (
    <Alone title={title} body={body} art={art}>
      {action && <Button {...action} style={styles.aloneButton} />}
    </Alone>
  );
}

/** Something to know or fix, in a list of its own, with at most one thing to press. */
export function Notice({
  title,
  body,
  action,
  quiet = false,
  icon,
}: {
  title?: ReactNode;
  body?: ReactNode;
  action?: { label: string; href?: string; onPress?: () => void };
  /** Nothing needs doing: one quiet line. */
  quiet?: boolean;
  icon?: IconName;
}) {
  const t = useTheme();
  const inGroup = useContext(InGroup);
  const space = useSpaceTo(16);
  if (quiet && !title && !action)
    return (
      <View style={styles.aside} accessibilityLiveRegion="polite">
        {icon && <Icon name={icon} color={t.cardQuiet} size={16} />}
        <Txt kind="small" color={t.cardQuiet} style={styles.shrink}>
          {words(body)}
        </Txt>
      </View>
    );
  return (
    <View
      accessibilityLiveRegion="polite"
      testID={typeof title === 'string' ? `notice ${title}` : undefined}
      style={[
        styles.notice,
        { backgroundColor: t.card, marginBottom: inGroup ? 0 : space },
      ]}
    >
      <Icon name={icon ?? 'warn'} color={quiet ? t.link : t.bad} size={24} />
      <View style={styles.grow}>
        {title && (
          <Txt kind="strong" color={t.cardInk}>
            {words(title)}
          </Txt>
        )}
        {body ? (
          <Txt kind="small" color={title ? t.cardQuiet : t.cardInk}>
            {words(body)}
          </Txt>
        ) : null}
        {action && (
          <Press
            href={action.href}
            onPress={action.onPress}
            accessibilityLabel={action.label}
            ripple={t.link}
            style={styles.noticeAct}
          >
            <Txt kind="card" color={t.link}>
              {action.label}
            </Txt>
          </Press>
        )}
      </View>
    </View>
  );
}

/** Something to know before going on. */
export function Slip({
  title,
  children,
}: {
  title?: string;
  children?: ReactNode;
  on?: On;
}) {
  const t = useTheme();
  return (
    <View style={[styles.slip, { backgroundColor: t.high }]}>
      {title && (
        <Txt kind="small" weight={600} color={t.cardInk}>
          {title}
        </Txt>
      )}
      {children ? (
        <Txt kind="small" color={t.cardInk}>
          {words(children)}
        </Txt>
      ) : null}
    </View>
  );
}

/** What went wrong, in words, under what caused it; read out when it appears. */
export function Problem({ children }: { children?: string | null }) {
  const t = useTheme();
  useEffect(() => {
    if (children) buzz.refused();
  }, [children]);
  if (!children) return null;
  return (
    <Txt
      kind="small"
      color={t.bad}
      accessibilityLiveRegion="assertive"
      style={styles.problem}
    >
      {words(children)}
    </Txt>
  );
}

/** A switch with its words, inside a `Card`. */
export function SwitchRow({
  first = false,
  on: _on,
  ...rest
}: {
  label: string;
  small?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  on?: On;
  busy?: boolean;
  disabled?: boolean;
  first?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={styles.bleed}>
      {!first && (
        <View style={[styles.rowLine, { backgroundColor: t.ground }]} />
      )}
      <ListSwitch {...rest} />
    </View>
  );
}

/**
 * A few choices of which one is on. Two to four that share the width are Google's joined buttons, the chosen one
 * fully round; more, shortcuts, or very large words, are a row of chips that slides.
 */
export function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
  fill = false,
  bleed = 16,
  loose = false,
}: {
  options: readonly {
    id: T;
    label: string;
    /** Small after it: how many there are. */
    note?: string;
    disabled?: boolean;
  }[];
  value: T | null;
  onChange: (next: T) => void;
  on?: On | 'ground';
  label: string;
  /** Share the width equally. */
  fill?: boolean;
  /** How far the row runs under its card's own padding while it slides. */
  bleed?: number;
  /** Shortcuts, of which usually none is on: never joined. */
  loose?: boolean;
}) {
  const t = useTheme();
  const big = useBigWords();
  const spoken = useSpoken();
  // On a page, 20 above what they choose; where nothing spaces them, that is said there.
  const page = useContext(Spaced);
  const marginBottom = page ? 20 - page : 0;
  const joined = fill && !loose && !big && options.length <= 4;
  const chips = options.map((option, i) => {
    const picked = option.id === value;
    const ink = option.disabled
      ? t.cardQuiet
      : picked
        ? joined
          ? t.lilacInk
          : t.fillInk
        : t.cardQuiet;
    const press = {
      accessibilityRole: 'radio',
      accessibilityState: { checked: picked, disabled: option.disabled },
      accessibilityLabel: spoken(
        option.note ? `${option.label}, ${option.note}` : option.label,
      ),
      disabled: option.disabled,
      onPress: () => {
        if (!picked) buzz.step();
        onChange(option.id);
      },
    } as const;
    return joined ? (
      <View key={option.id} style={styles.grow}>
        <Press
          {...press}
          style={[
            styles.part,
            i === 0 ? styles.partFirst : null,
            i === options.length - 1 ? styles.partLast : null,
            { backgroundColor: picked ? t.lilac : t.high },
            picked ? styles.partOn : null,
          ]}
        >
          <Txt
            kind="card"
            weight={picked ? 800 : 700}
            color={ink}
            center
            maxFontSizeMultiplier={1.3}
          >
            {words(option.label)}
          </Txt>
        </Press>
      </View>
    ) : (
      <Press
        key={option.id}
        {...press}
        give={1}
        style={[styles.chipRoom, option.disabled ? styles.faint : null]}
      >
        <View
          style={[
            styles.chip,
            picked
              ? { backgroundColor: t.fill, borderColor: t.fill }
              : { borderColor: t.cardLine },
          ]}
        >
          {picked && !loose && (
            <Icon name="check" color={ink} size={18} width={2.2} />
          )}
          <Txt kind="label" color={ink} maxFontSizeMultiplier={1.4}>
            {words(option.label)}
          </Txt>
          {option.note && (
            <Txt kind="label" color={ink} maxFontSizeMultiplier={1.4}>
              {option.note}
            </Txt>
          )}
        </View>
      </Press>
    );
  });
  return joined ? (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      testID={`choose ${label}`}
      style={[styles.joined, { marginBottom }]}
    >
      {chips}
    </View>
  ) : (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      testID={`choose ${label}`}
      style={{ marginHorizontal: -bleed, flexGrow: 0 }}
      contentContainerStyle={[styles.chips, { paddingHorizontal: bleed }]}
    >
      {chips}
    </ScrollView>
  );
}

/** One of several, down the page, its round filled. Inside a `Card`; on its own it is a `ListPick`. */
export function Choices<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly {
    id: T;
    label: string;
    small?: string;
    disabled?: boolean;
  }[];
  value: T | null;
  onChange: (next: T) => void;
  label: string;
  on?: On;
}) {
  const t = useTheme();
  const spoken = useSpoken();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={styles.bleed}
    >
      {options.map((option, i) => (
        <View key={option.id}>
          {i > 0 && (
            <View style={[styles.rowLine, { backgroundColor: t.ground }]} />
          )}
          <ListRow
            title={option.label}
            small={option.small}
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
            before={<Round on={option.id === value} />}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 8,
  },
  cardLink: {
    minHeight: TAP,
    minWidth: TAP,
    justifyContent: 'center',
    paddingHorizontal: 12,
    marginVertical: -14,
    marginRight: -12,
    borderRadius: RADIUS.full,
  },
  stack: { gap: 20 },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  face: { alignItems: 'center', justifyContent: 'center' },
  // A row runs to the edges of its card, so all of it lights up under the finger.
  bleed: { marginHorizontal: -16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  rowLine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    zIndex: 1,
  },
  rowWords: { flex: 1, minWidth: 0 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowEnd: { alignItems: 'flex-end', gap: 2 },
  rowUnder: { alignItems: 'flex-start', marginTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2 },
  pair: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 14,
    minHeight: TAP,
    alignItems: 'center',
    paddingVertical: 10,
  },
  pairUnder: { flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  pairLine: {
    position: 'absolute',
    top: 0,
    left: -16,
    right: -16,
    height: 2,
  },
  pairLabel: { flexShrink: 0, maxWidth: '60%' },
  pairValue: { flex: 1, textAlign: 'right' },
  steps: { marginVertical: 4, paddingHorizontal: 16 },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingVertical: 8,
  },
  bones: { gap: 12 },
  boneRows: { paddingHorizontal: 16 },
  boneRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  boneWords: { flex: 1, gap: 8 },
  alone: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexGrow: 1,
    minHeight: 320,
    paddingVertical: 20,
    paddingHorizontal: 24,
  },
  one: { alignItems: 'flex-start', gap: 8, marginTop: 16, marginBottom: 28 },
  aloneTop: { minHeight: 0, flexGrow: 0, paddingTop: 48 },
  aloneTitle: { marginTop: 6 },
  aloneBody: { maxWidth: 320, marginBottom: 10 },
  aloneButton: { alignSelf: 'center' },
  aside: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: RADIUS.notice,
  },
  noticeAct: {
    minHeight: TAP,
    justifyContent: 'center',
    alignSelf: 'flex-end',
    paddingHorizontal: 16,
    marginTop: 4,
    marginRight: -8,
    marginBottom: -8,
    borderRadius: RADIUS.full,
  },
  slip: {
    marginVertical: 6,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: RADIUS.slip,
  },
  problem: { marginTop: 6, marginHorizontal: 16 },
  chips: { gap: 8 },
  chipRoom: { minHeight: TAP, minWidth: TAP, justifyContent: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 32,
    paddingVertical: 4,
    paddingHorizontal: 13,
    borderRadius: 8,
    borderWidth: 1,
  },
  faint: { opacity: 0.5 },
  joined: { flexDirection: 'row', gap: 2 },
  part: {
    minHeight: TAP,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  partFirst: { borderTopLeftRadius: 24, borderBottomLeftRadius: 24 },
  partLast: { borderTopRightRadius: 24, borderBottomRightRadius: 24 },
  partOn: {
    borderRadius: 24,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
});
