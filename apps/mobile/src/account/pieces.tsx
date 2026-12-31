import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import type { HeartMood } from '@/components/dashboard-redesign/heart';
import { useHeartBeside, useSideFace } from '~/pad/width';
import { Heart } from '~/ui/heart';
import { Icon, type IconName } from '~/ui/icon';
import { Alone, Mark, Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

// What the iPhone's sign up, signing in and getting back in are made of (the board, batch 20).

/** How far along they are: in the middle of the phone's own bar. */
export function StepBars({ at, of }: { at: number; of: number }) {
  const t = useTheme();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Step ${at} of ${of}`}
      style={styles.bars}
    >
      {Array.from({ length: of }, (_, i) => (
        <View
          key={i}
          style={[styles.bar, { backgroundColor: i < at ? t.link : t.tile }]}
        />
      ))}
    </View>
  );
}

/** Longer than this, and there has to be something to press. */
const LONG_MS = 8000;

/** Before it is known which step comes first. */
export function Wait({
  label,
  onAgain,
}: {
  label: string;
  /** For what is only asked once: offered when no answer has come. */
  onAgain?: () => void;
}) {
  const t = useTheme();
  const [long, setLong] = useState(false);
  useEffect(() => {
    const later = setTimeout(() => setLong(true), LONG_MS);
    return () => clearTimeout(later);
  }, []);
  if (long && onAgain)
    return (
      <Said
        icon="warn"
        title="That didn’t load"
        foot={<Button label="Try again" kind="purple" full onPress={onAgain} />}
      >
        Check your connection and try again.
      </Said>
    );
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      style={[styles.wait, { backgroundColor: t.ground }]}
    >
      <ActivityIndicator color={t.cardQuiet} />
    </View>
  );
}

/** A code's own page, under the boxes: what is wrong, that it is being checked, or a new one to ask for. */
export function UnderCode({
  problem,
  busy,
  sent = false,
  onAgain,
}: {
  problem: string;
  busy: boolean;
  sent?: boolean;
  /** None where the server has no second one to give. */
  onAgain?: () => void;
}) {
  const t = useTheme();
  return (
    <View style={styles.under}>
      <Problem>{problem}</Problem>
      {sent && !busy && !problem && (
        <Txt kind="small" color={t.good} accessibilityLiveRegion="polite">
          Sent. Use the newest email.
        </Txt>
      )}
      {busy ? (
        <View style={styles.spin}>
          <ActivityIndicator
            color={t.cardQuiet}
            accessibilityLabel="Checking"
          />
        </View>
      ) : (
        onAgain && (
          <Button label="Send a new code" kind="plain" full onPress={onAgain} />
        )
      )}
    </View>
  );
}

const ANDROID = Platform.OS === 'android';

/** One thing to say, in the middle of the page: a heart or an icon, its words, and what comes next below. */
export function Said({
  heart,
  icon,
  good = false,
  title,
  children,
  foot,
  start = false,
  testID,
}: {
  heart?: HeartMood;
  icon?: IconName;
  /** Done and right: the icon is white on green. */
  good?: boolean;
  title: string;
  children?: ReactNode;
  foot?: ReactNode;
  /** It ends a page that has its name in the bar: Android's words begin at the left, under it. */
  start?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  const beside = useHeartBeside();
  useSideFace(heart ?? (icon === 'lock' || icon === 'warn' ? 'none' : 'glad'));
  if (ANDROID && start && icon)
    return (
      <Screen foot={foot} testID={testID}>
        <Alone
          start
          art={<Mark icon={icon} good={good} />}
          title={title}
          body={children}
        />
      </Screen>
    );
  return (
    <Screen middle foot={foot} testID={testID}>
      <View style={styles.said}>
        {/* Beside an iPad's purple there is one already. */}
        {heart && !beside && (
          <View testID="said-heart">
            <Heart mood={heart} size={200} />
          </View>
        )}
        {icon && ANDROID && <Mark icon={icon} good={good} />}
        {icon && !ANDROID && (
          <View
            style={[
              styles.icon,
              { backgroundColor: good ? '#1c7a37' : t.tile },
            ]}
          >
            <Icon
              name={icon}
              size={40}
              width={2.6}
              color={good ? '#ffffff' : t.ink}
            />
          </View>
        )}
        <Txt kind="title" color={t.ink} center accessibilityRole="header">
          {title}
        </Txt>
        {typeof children === 'string' ? (
          <Txt color={t.cardQuiet} center style={styles.words}>
            {children}
          </Txt>
        ) : (
          children
        )}
      </View>
    </Screen>
  );
}

/** Runs once each time something that was on its way has been answered. */
export function useSettled(busy: boolean, then: () => void): void {
  const was = useRef(busy);
  const answered = useEffectEvent(then);
  useEffect(() => {
    if (was.current && !busy) answered();
    was.current = busy;
  }, [busy]);
}

/** Checks a code as soon as its six digits are there, once for each code typed. */
export function useSixDigits(code: string, check: () => void): void {
  const tried = useRef('');
  const run = useEffectEvent(check);
  useEffect(() => {
    if (code.length < 6) tried.current = '';
    else if (code !== tried.current) {
      tried.current = code;
      run();
    }
  }, [code]);
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', gap: 5, alignItems: 'center' },
  bar: { width: 22, height: 5, borderRadius: 3 },
  wait: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  under: { alignItems: 'center', gap: 6, marginTop: 2 },
  spin: { minHeight: 50, justifyContent: 'center' },
  said: { alignItems: 'center', gap: 8 },
  icon: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  words: { maxWidth: 300 },
});
