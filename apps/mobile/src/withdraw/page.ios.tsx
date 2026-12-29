import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  cubicBezier,
  useReducedMotion,
} from 'react-native-reanimated';
import { Icon, type IconName } from '~/ui/icon';
import { Alone } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

// What the pages of the iPhone's Withdraw are made of (the board, batches 20 and 23).

export const AWAY = 'Offline. You can withdraw when you’re back.';

/** A small sentence at the top, in the middle, over boxes or dots to fill in. */
export const Lead = ({ children }: { children: ReactNode }) => (
  <Txt
    kind="small"
    color={useTheme().cardQuiet}
    center
    style={styles.lead}
    accessibilityLiveRegion="polite"
  >
    {children}
  </Txt>
);

/** What is wrong with what is above it, in the middle; `quiet` in its place when nothing is. */
export function Wrong({
  children,
  quiet,
}: {
  children: string;
  quiet?: ReactNode;
}) {
  const t = useTheme();
  return children ? (
    <Txt
      kind="small"
      color={t.bad}
      center
      accessibilityLiveRegion="assertive"
      style={styles.wrong}
    >
      {children}
    </Txt>
  ) : quiet ? (
    <Txt kind="small" color={t.cardQuiet} center style={styles.wrong}>
      {quiet}
    </Txt>
  ) : null;
}

/** One thing to say at the top of a page, and what can be done about it at the foot. */
export const One = ({
  icon,
  title,
  body,
  children,
  foot,
}: {
  icon: IconName;
  title: string;
  body?: ReactNode;
  /** Under it, as wide as the page. */
  children?: ReactNode;
  foot?: ReactNode;
}) => (
  <Screen testID="withdraw" foot={foot} offline={AWAY}>
    <Alone top icon={icon} title={title} body={body} />
    {children}
  </Screen>
);

const COMES = {
  animationName: {
    from: { opacity: 0, transform: [{ scale: 0.9 }] },
    to: { opacity: 1, transform: [{ scale: 1 }] },
  },
  animationDuration: 300,
  animationTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  animationFillMode: 'both',
} as const;

/** How it went, in a circle: white on green or red, or on the page's own grey while nobody knows. */
export function Mark({
  icon,
  tone,
}: {
  icon: IconName;
  tone: 'good' | 'bad' | 'wait';
}) {
  const t = useTheme();
  const still = useReducedMotion();
  return (
    <Animated.View
      style={[
        styles.mark,
        {
          backgroundColor:
            tone === 'good'
              ? '#1c7a37'
              : tone === 'bad'
                ? t.dark
                  ? '#b3261e'
                  : '#c8201a'
                : t.tile,
        },
        still ? null : COMES,
      ]}
    >
      <Icon
        name={icon}
        size={38}
        width={2.6}
        color={tone === 'wait' ? t.ink : '#ffffff'}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  lead: { marginTop: 20, marginBottom: 14, marginHorizontal: 16 },
  wrong: { marginHorizontal: 16 },
  mark: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
});
