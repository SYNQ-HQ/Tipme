import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  cubicBezier,
  useReducedMotion,
} from 'react-native-reanimated';
import { Icon, type IconName } from '~/ui/icon';
import { Money } from '~/ui/money';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

// What the pages of Withdraw are made of on Android (the board, batches 32 and 33): words start at the left, under
// the name in the bar.

export const AWAY = 'Offline. You can withdraw when you’re back.';
/** An iPhone's stand in the middle. */
export const MIDDLE = false;

/** A sentence at the top, over what is to be filled in. */
export const Lead = ({ children }: { children: ReactNode }) => (
  <Txt
    color={useTheme().cardQuiet}
    style={styles.lead}
    accessibilityLiveRegion="polite"
  >
    {children}
  </Txt>
);

/** What is wrong with what is above it; `quiet` in its place when nothing is. */
export function Wrong({
  children,
  quiet,
  middle = MIDDLE,
}: {
  children: string;
  quiet?: ReactNode;
  middle?: boolean;
}) {
  const t = useTheme();
  return children ? (
    <Txt
      kind="small"
      color={t.bad}
      center={middle}
      accessibilityLiveRegion="assertive"
    >
      {children}
    </Txt>
  ) : quiet ? (
    <Txt kind="small" color={t.cardQuiet}>
      {quiet}
    </Txt>
  ) : null;
}

const Words = ({ title, body }: { title: ReactNode; body?: ReactNode }) => {
  const t = useTheme();
  return (
    <>
      <Txt kind="title" color={t.ink} accessibilityRole="header">
        {title}
      </Txt>
      {body ? <Txt color={t.cardQuiet}>{body}</Txt> : null}
    </>
  );
};

/** One thing to say at the top of a page, and what can be done about it at the foot. */
export const One = ({
  icon,
  title,
  body,
  children,
  foot,
  offline = AWAY,
}: {
  icon: IconName;
  title: string;
  body?: ReactNode;
  /** Under it, as wide as the page. */
  children?: ReactNode;
  foot?: ReactNode;
  /** False: it does the same without a connection. */
  offline?: string | false;
}) => {
  const t = useTheme();
  return (
    <Screen testID="withdraw" foot={foot} offline={offline}>
      <View style={styles.one} accessibilityLiveRegion="polite">
        <Icon name={icon} color={t.link} size={40} />
        <Words title={title} body={body} />
      </View>
      {children}
    </Screen>
  );
};

/** What arrives, large, and under it where. */
export function Arrives({
  minor,
  lines,
}: {
  minor: string | bigint;
  lines: readonly string[];
}) {
  const t = useTheme();
  return (
    <View style={styles.arrives}>
      <Txt
        kind="big"
        color={t.ink}
        maxFontSizeMultiplier={1.2}
        adjustsFontSizeToFit
        numberOfLines={1}
      >
        <Money minor={minor} />
      </Txt>
      {lines.map((line) => (
        <Txt key={line} color={t.cardQuiet}>
          {line}
        </Txt>
      ))}
    </View>
  );
}

const COMES = {
  animationName: {
    from: { opacity: 0, transform: [{ scale: 0.9 }] },
    to: { opacity: 1, transform: [{ scale: 1 }] },
  },
  animationDuration: 300,
  animationTimingFunction: cubicBezier(0.05, 0.7, 0.1, 1),
  animationFillMode: 'both',
} as const;

/** How it ended: a mark, green or red once it is known, and what happened. */
export function Ended({
  icon,
  tone,
  title,
  body,
  children,
}: {
  icon: IconName;
  tone: 'good' | 'bad' | 'wait';
  title: ReactNode;
  body: ReactNode;
  children?: ReactNode;
  /** How an iPhone spaces it. */
  style?: ViewStyle;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const [ground, ink] = {
    good: [t.good, t.goodInk],
    bad: [t.bad, t.badInk],
    wait: [t.fill, t.fillInk],
  }[tone] as [string, string];
  return (
    <View style={styles.one} accessibilityLiveRegion="polite">
      <Animated.View
        key={tone}
        testID={`mark-${tone}`}
        style={[styles.mark, { backgroundColor: ground }, still ? null : COMES]}
      >
        <Icon name={icon} size={36} width={2.4} color={ink} />
      </Animated.View>
      <Words title={title} body={body} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  lead: { marginTop: 8, marginBottom: 20 },
  one: { alignItems: 'flex-start', gap: 8, marginTop: 16, marginBottom: 28 },
  arrives: { gap: 1, marginTop: 8, marginBottom: 20 },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
});
