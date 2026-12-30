import { useEffect, useState, type ReactNode } from 'react';
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import type { TagTone } from '@/lib/redesign-tips';
import { Icon, type IconName } from './icon';
import { Sentence, useSpoken } from './money';
import { Button, buzz, Press } from './press';
import {
  BRAND,
  GAP,
  RADIUS,
  TAP,
  useBigWords,
  useTheme,
  useWide,
} from './theme';
import { Txt } from './type';

// The small pieces every screen uses, as the redesigned dashboard draws them. A piece on a black card
// (`on="card"`) reads; the same piece on a white panel or sheet (`on="sheet"`) changes something.
export type On = 'card' | 'sheet';
export function useInk(on: On) {
  const t = useTheme();
  return on === 'card'
    ? {
        ink: t.cardInk,
        quiet: t.cardQuiet,
        line: t.cardLine,
        link: t.link,
        tile: '#ffffff1c',
      }
    : {
        ink: t.sheetInk,
        quiet: t.sheetQuiet,
        line: t.sheetLine,
        link: t.sheetLink,
        tile: t.sheetTile,
      };
}

/** Words that may name an amount: hidden with the rest. */
export const words = (inside: ReactNode) =>
  typeof inside === 'string' ? <Sentence text={inside} /> : inside;

/** A black card, for reading. */
export function Card({
  title,
  link,
  children,
  style,
  label,
  testID,
}: {
  title?: string;
  /** Top right: somewhere with more of this, or something to do about it. */
  link?: { label: string; href?: string; onPress?: () => void };
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  label?: string;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <View
      testID={testID}
      accessibilityLabel={label}
      style={[styles.card, { backgroundColor: t.card }, style]}
    >
      {title && (
        <View style={styles.cardTop}>
          <Txt
            kind="card"
            color={t.cardInk}
            accessibilityRole="header"
            style={styles.grow}
          >
            {title}
          </Txt>
          {link && (
            <Press
              href={link.href}
              onPress={link.onPress}
              accessibilityLabel={`${link.label}, ${title}`}
              style={styles.cardLink}
            >
              <Txt kind="small" weight={700} color={t.link}>
                {link.label}
              </Txt>
            </Press>
          )}
        </View>
      )}
      {children}
    </View>
  );
}

/** A white panel, for changing. */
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
  const t = useTheme();
  return (
    <View
      testID={testID}
      style={[styles.panel, { backgroundColor: t.sheet }, style]}
    >
      {title && (
        <Txt kind="panel" color={t.sheetInk} accessibilityRole="header">
          {title}
        </Txt>
      )}
      {children}
    </View>
  );
}

/** Cards one under the other; side by side where there's room (a tablet or an open foldable). */
export function Columns({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const wide = useWide();
  const all = Array.isArray(children)
    ? children.flat().filter(Boolean)
    : [children].filter(Boolean);
  return (
    <View style={[wide ? styles.columns : styles.stack, style]}>
      {all.map((child, i) => (
        <View key={i} style={wide ? styles.column : undefined}>
          {child}
        </View>
      ))}
    </View>
  );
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

/** The round letter, icon or picture that starts a row. */
export function Face({
  name,
  icon = 'tips',
  size = 36,
}: {
  name?: string | null;
  icon?: IconName;
  size?: number;
}) {
  const first = Array.from((name ?? '').trim())[0]?.toUpperCase();
  return (
    <View
      style={[
        styles.face,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {first ? (
        <Txt
          weight={800}
          color={BRAND.white}
          style={{ fontSize: size * 0.4, lineHeight: size * 0.55 }}
          maxFontSizeMultiplier={1}
        >
          {first}
        </Txt>
      ) : (
        <Icon name={icon} color={BRAND.white} size={size * 0.47} />
      )}
    </View>
  );
}

/** One line of a list. It leads somewhere, does something, or only says something. */
export function Row({
  title,
  small,
  before,
  after,
  end,
  href,
  onPress,
  on = 'card',
  first = false,
  lines = 2,
  label,
  chev,
  disabled,
  testID,
}: {
  title: ReactNode;
  small?: ReactNode;
  /** Before the words: a face, a tick, an icon. */
  before?: ReactNode;
  /** Beside the title: the dot for something new. */
  after?: ReactNode;
  /** At the right: an amount, a tag. */
  end?: ReactNode;
  href?: string;
  onPress?: () => void;
  on?: On;
  /** No line above it. */
  first?: boolean;
  lines?: number;
  label?: string;
  /** The arrow; on when it leads somewhere and nothing stands at the right. */
  chev?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const c = useInk(on);
  const under = useBigWords();
  const goes = Boolean(href ?? onPress);
  const inside = (
    <View
      style={[
        styles.row,
        first ? null : { borderTopWidth: 1, borderTopColor: c.line },
      ]}
    >
      {before}
      <View style={styles.rowWords}>
        <View style={styles.rowTitle}>
          <Txt kind="strong" color={c.ink} style={styles.shrink}>
            {words(title)}
          </Txt>
          {after}
        </View>
        {small ? (
          <Txt kind="tiny" color={c.quiet} numberOfLines={lines}>
            {words(small)}
          </Txt>
        ) : null}
        {end && under && <View style={styles.rowUnder}>{end}</View>}
      </View>
      {end && !under && <View style={styles.rowEnd}>{end}</View>}
      {(chev ?? (goes && !end)) && (
        <View style={styles.chev}>
          <Icon name="chev" color={c.ink} size={17} />
        </View>
      )}
    </View>
  );
  return goes ? (
    <Press
      href={href}
      onPress={onPress}
      give={0.99}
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
  );
}

/** Something to fix, or something new. */
export function Dot({ label, color }: { label: string; color: string }) {
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={[styles.dot, { backgroundColor: color }]}
    />
  );
}

const TAGS: Record<
  TagTone,
  { dark: [string, string]; light: [string, string] }
> = {
  wait: { dark: ['#4a3410', '#ffd48a'], light: ['#fff0d0', '#6b4300'] },
  bad: { dark: ['#4d1b18', '#ffb4ad'], light: ['#ffe3e0', '#8f1d15'] },
  good: { dark: ['#123b26', '#8ce8b4'], light: ['#dcf5e6', '#0f5a33'] },
};
export function Tag({
  tone,
  on = 'card',
  children,
}: {
  tone: TagTone;
  on?: On;
  children: string;
}) {
  const t = useTheme();
  const [bg, ink] =
    TAGS[tone][on === 'sheet' && t.look !== 'dark' ? 'light' : 'dark'];
  return (
    <View style={[styles.tag, { backgroundColor: bg }]}>
      <Txt kind="label" weight={700} color={ink}>
        {children}
      </Txt>
    </View>
  );
}

/** A setup step's circle: filled with a tick once done. */
export const Tick = ({ done }: { done: boolean }) => (
  <View style={[styles.tick, done ? styles.tickDone : null]}>
    {done && <Icon name="check" color={BRAND.white} size={13} width={3} />}
  </View>
);

/** What it is, and its value. */
export function Pair({
  label,
  children,
  on = 'sheet',
  first = false,
}: {
  label: string;
  children: ReactNode;
  on?: On;
  first?: boolean;
}) {
  const c = useInk(on);
  return (
    <View
      style={[
        styles.pair,
        first ? null : { borderTopWidth: 1, borderTopColor: c.line },
      ]}
      accessible
    >
      <Txt color={c.quiet} style={styles.pairLabel}>
        {label}
      </Txt>
      <Txt weight={700} color={c.ink} style={styles.pairValue}>
        {words(children)}
      </Txt>
    </View>
  );
}

/** How far money got, step by step: said in words too, never by colour alone. */
export function Steps({
  steps,
  on = 'sheet',
}: {
  steps: readonly {
    label: string;
    small: string;
    state: 'done' | 'next' | 'bad';
  }[];
  on?: On;
}) {
  const c = useInk(on);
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
          <View
            style={[
              styles.stepMark,
              step.state === 'done' && { backgroundColor: BRAND.purple },
            ]}
          >
            {step.state !== 'next' && (
              <Icon
                name={step.state === 'bad' ? 'x' : 'check'}
                color={step.state === 'done' ? BRAND.white : BRAND.black}
                size={13}
                width={3}
              />
            )}
          </View>
          <View style={styles.grow}>
            <Txt weight={700} color={c.ink} style={{ lineHeight: 21 }}>
              {step.label}
            </Txt>
            {step.small ? (
              <Txt kind="tiny" color={c.quiet}>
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
  on = 'card',
}: {
  height: number;
  width?: ViewStyle['width'];
  on?: On | 'ground';
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const color =
    on === 'ground' ? t.tile : on === 'sheet' ? t.sheetTile : '#ffffff1a';
  return (
    <Animated.View
      style={[
        {
          height,
          width,
          borderRadius: Math.min(14, height / 2),
          backgroundColor: color,
        },
        !still &&
          ({
            animationName: { from: { opacity: 1 }, to: { opacity: 0.5 } },
            animationDuration: 1300,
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

/** A read that failed with nothing to show: say so, try again, or tell us. */
export function LoadFailed({
  onRetry,
  title = 'That didn’t load.',
  body = 'Your money is safe. Check your connection and try again.',
}: {
  onRetry: () => Promise<unknown>;
  title?: string;
  body?: string;
}) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <View accessibilityLiveRegion="polite">
        <Txt kind="lead" color={t.cardInk}>
          {title}
        </Txt>
        <Txt color={t.cardQuiet} style={styles.quiet}>
          {body}
        </Txt>
      </View>
      <View style={styles.acts}>
        <Button
          label="Try again"
          kind="white"
          small
          busy={busy}
          onPress={() => {
            setBusy(true);
            void onRetry().finally(() => setBusy(false));
          }}
        />
        <Button label="Tell us" kind="card" small href="/dashboard/help" />
      </View>
    </Card>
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
  const t = useTheme();
  return (
    <Card>
      {art}
      <Txt kind="lead" color={t.cardInk}>
        {title}
      </Txt>
      {body && (
        <Txt color={t.cardQuiet} style={styles.quiet}>
          {words(body)}
        </Txt>
      )}
      {action && (
        <View style={styles.acts}>
          <Button {...action} kind="white" small />
        </View>
      )}
    </Card>
  );
}

/** A white notice on the ground: something to know or fix, with at most one thing to press. */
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
  /** See-through, for what needs nothing done. */
  quiet?: boolean;
  icon?: IconName;
}) {
  const t = useTheme();
  const ink = quiet ? t.ink : BRAND.black;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: quiet ? t.tile : BRAND.white }]}
    >
      {icon && <Icon name={icon} color={ink} />}
      <View style={styles.noticeWords}>
        {title && (
          <Txt kind="strong" color={ink}>
            {words(title)}
          </Txt>
        )}
        {body ? (
          <Txt kind="small" color={ink}>
            {words(body)}
          </Txt>
        ) : null}
      </View>
      {action && (
        <Button {...action} kind={quiet ? 'ground' : 'black'} light small />
      )}
    </View>
  );
}

/** A quiet box inside a sheet or panel: something to know before going on. */
export function Slip({
  title,
  children,
  on = 'sheet',
}: {
  title?: string;
  children?: ReactNode;
  on?: On;
}) {
  const c = useInk(on);
  return (
    <View style={[styles.slip, { backgroundColor: c.tile }]}>
      {title && (
        <Txt kind="small" weight={700} color={c.ink}>
          {title}
        </Txt>
      )}
      {children ? (
        <Txt kind="small" weight={600} color={c.ink}>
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
      weight={600}
      color={t.look === 'dark' ? '#ff9b93' : '#b3261e'}
      accessibilityLiveRegion="assertive"
      style={styles.problem}
    >
      {words(children)}
    </Txt>
  );
}

/** A switch with its words. The whole row turns it. */
export function SwitchRow({
  label,
  small,
  value,
  onChange,
  on = 'card',
  busy = false,
  disabled = false,
  first = false,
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
  const spoken = useSpoken();
  const c = useInk(on);
  return (
    <Press
      give={1}
      accessibilityRole="switch"
      accessibilityLabel={spoken(small ? `${label}. ${small}` : label)}
      accessibilityState={{ checked: value, busy, disabled }}
      disabled={disabled || busy}
      onPress={() => {
        buzz.step();
        onChange(!value);
      }}
      style={[
        styles.switchRow,
        first ? null : { borderTopWidth: 1, borderTopColor: c.line },
      ]}
    >
      <View style={styles.grow}>
        <Txt weight={600} color={c.ink} style={{ lineHeight: 22 }}>
          {words(label)}
        </Txt>
        {small && (
          <Txt kind="tiny" color={c.quiet}>
            {words(small)}
          </Txt>
        )}
      </View>
      <View
        style={[
          styles.track,
          {
            backgroundColor: value ? BRAND.purple : '#6d6878',
            opacity: disabled ? 0.5 : 1,
          },
        ]}
      >
        <Animated.View
          style={[styles.knob, { transform: [{ translateX: value ? 20 : 0 }] }]}
        />
      </View>
    </Press>
  );
}

/** A few choices of which one is on: filters, amounts, periods. They slide sideways when they don't fit. */
export function Chips<T extends string>({
  options,
  value,
  onChange,
  on = 'card',
  label,
  fill = false,
  bleed = 20,
}: {
  options: readonly { id: T; label: string; disabled?: boolean }[];
  value: T | null;
  onChange: (next: T) => void;
  on?: On | 'ground';
  label: string;
  /** Share the width equally instead of sliding, unless the phone's words are too large to share it. */
  fill?: boolean;
  /** How far the row runs under its card's own padding while it slides. */
  bleed?: number;
}) {
  const t = useTheme();
  const onSheet = on === 'sheet';
  const spoken = useSpoken();
  const share = useWindowDimensions().fontScale <= 1.3 && fill;
  const chips = options.map((option) => {
    const picked = option.id === value;
    const bg = picked
      ? onSheet
        ? t.sheetInk
        : BRAND.white
      : on === 'ground'
        ? t.tile
        : onSheet
          ? t.sheetTile
          : '#ffffff1c';
    const ink = picked
      ? onSheet
        ? t.sheet
        : BRAND.black
      : option.disabled
        ? onSheet
          ? t.sheetQuiet
          : t.cardQuiet
        : onSheet
          ? t.sheetInk
          : on === 'ground'
            ? t.ink
            : t.cardInk;
    return (
      <View key={option.id} style={share ? styles.grow : undefined}>
        <Press
          accessibilityRole="radio"
          accessibilityState={{ checked: picked, disabled: option.disabled }}
          accessibilityLabel={spoken(option.label)}
          disabled={option.disabled}
          onPress={() => {
            if (!picked) buzz.step();
            onChange(option.id);
          }}
          style={[styles.chip, { backgroundColor: bg }]}
        >
          <Txt kind="small" weight={700} color={ink} center>
            {words(option.label)}
          </Txt>
        </Press>
      </View>
    );
  });
  return share ? (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={styles.chipsFill}
    >
      {chips}
    </View>
  ) : (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{ marginHorizontal: -bleed, flexGrow: 0 }}
      contentContainerStyle={[styles.chips, { paddingHorizontal: bleed }]}
    >
      {chips}
    </ScrollView>
  );
}

/** One of several, down the page, each with its own words. */
export function Choices<T extends string>({
  options,
  value,
  onChange,
  label,
  on = 'sheet',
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
  const spoken = useSpoken();
  const c = useInk(on);
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => (
        <Press
          key={option.id}
          give={0.99}
          disabled={option.disabled}
          accessibilityRole="radio"
          accessibilityLabel={spoken(
            option.small ? `${option.label}. ${option.small}` : option.label,
          )}
          accessibilityState={{
            checked: option.id === value,
            disabled: option.disabled,
          }}
          onPress={() => {
            if (option.id !== value) buzz.step();
            onChange(option.id);
          }}
          style={[styles.choice, option.disabled ? { opacity: 0.55 } : null]}
        >
          <View
            style={[
              styles.radio,
              { borderColor: option.id === value ? BRAND.purple : '#8b8596' },
            ]}
          >
            {option.id === value && <View style={styles.radioOn} />}
          </View>
          <View style={styles.grow}>
            <Txt weight={600} color={c.ink} style={{ lineHeight: 22 }}>
              {words(option.label)}
            </Txt>
            {option.small && (
              <Txt kind="tiny" color={c.quiet}>
                {words(option.small)}
              </Txt>
            )}
          </View>
        </Press>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 20, borderRadius: RADIUS.card, borderCurve: 'continuous' },
  panel: { padding: 24, borderRadius: RADIUS.card, borderCurve: 'continuous' },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 32,
    marginBottom: 6,
  },
  cardLink: {
    minHeight: TAP,
    minWidth: TAP,
    marginVertical: -6,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: GAP },
  column: { flex: 1, minWidth: 0 },
  stack: { gap: GAP },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  face: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.purple,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 9,
  },
  rowWords: { flex: 1, minWidth: 0 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowEnd: { alignItems: 'flex-end', gap: 3 },
  chev: { opacity: 0.6 },
  rowUnder: { alignItems: 'flex-start', marginTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tag: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    alignSelf: 'flex-start',
  },
  tick: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: '#ffffff8c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickDone: { borderColor: BRAND.purple, backgroundColor: BRAND.purple },
  pair: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 14,
    paddingVertical: 11,
  },
  pairLabel: { flexShrink: 0, maxWidth: '60%' },
  pairValue: { flex: 1, textAlign: 'right' },
  steps: { marginVertical: 10 },
  step: { flexDirection: 'row', gap: 12, paddingVertical: 8 },
  stepMark: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#cfcad9',
  },
  bones: { gap: 12 },
  quiet: { marginTop: 4 },
  acts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
  notice: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: RADIUS.notice,
    borderCurve: 'continuous',
  },
  noticeWords: { flex: 1, minWidth: 180, gap: 2 },
  slip: {
    marginVertical: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADIUS.slip,
  },
  problem: { marginTop: 8 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 60,
    paddingVertical: 8,
  },
  track: { width: 50, height: 30, borderRadius: 15, padding: 3 },
  knob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: BRAND.white,
    transitionProperty: 'transform',
    transitionDuration: 180,
    transitionTimingFunction: 'ease-in-out',
  } as ViewStyle,
  chips: { gap: 8, paddingVertical: 4 },
  chipsFill: { flexDirection: 'row', gap: 8, marginVertical: 4 },
  chip: {
    minHeight: TAP,
    paddingHorizontal: 16,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 6,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: BRAND.purple,
  },
});
