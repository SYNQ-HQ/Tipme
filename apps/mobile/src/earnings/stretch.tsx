import { useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import type { EarningsPeriod } from '@tipme/contracts';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { Bars } from '~/ui/bars';
import { Icon } from '~/ui/icon';
import { Money, Sentence } from '~/ui/money';
import { Bones, Card } from '~/ui/parts';
import { Press, TextButton } from '~/ui/press';
import { useSpaceTo } from '~/ui/spaced';
import { TAP, useTheme, type Theme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { LookBar } from './look';

/** An amount, a line about it, and its bars: the one pressed shows its own amount until it is let go. */
export function Kept({
  minor,
  line,
  bars,
  period,
  name,
  verb = 'Kept',
}: {
  minor: string;
  line: string;
  /** Null while they are read, or when they don't add up. */
  bars: readonly LookBar[] | null;
  period: EarningsPeriod;
  /** What the bars are of: "2026". */
  name: string;
  /** What was done with it: gifts are given. */
  verb?: 'Kept' | 'Given';
}) {
  const t = useTheme();
  const hidden = useAmountsHidden();
  const [picked, setPicked] = useState<string | null>(null);
  const one = bars?.find((bar) => bar.key === picked);
  const worth = (bar: LookBar) =>
    hidden ? 'amount hidden' : formatNaira(bar.minor);
  return (
    <>
      <View accessible accessibilityLiveRegion="polite">
        <Txt kind="title" color={t.cardInk}>
          <Money minor={one?.minor ?? minor} />
        </Txt>
        <Txt kind="small" color={t.cardQuiet}>
          {one ? (
            `${verb} ${period === 'week' ? 'on' : period === 'month' ? 'from' : 'in'} ${one.name}`
          ) : (
            <Sentence text={line} />
          )}
        </Txt>
      </View>
      {bars && (
        <Bars
          bars={bars.map((bar) => ({
            ...bar,
            words: `${bar.name}, ${worth(bar)}`,
          }))}
          picked={picked}
          onPick={setPicked}
          flat={hidden}
          picture={
            bars.length > 7
              ? `${verb === 'Kept' ? 'What you kept' : 'What was given'} in ${name}: ${
                  hidden
                    ? 'amounts hidden'
                    : bars.map((bar) => `${bar.name} ${worth(bar)}`).join(', ')
                }`
              : undefined
          }
        />
      )}
    </>
  );
}

/** Google draws them as any other icon; Apple small, heavy and in the app's colour. */
const ARROW =
  Platform.OS === 'android'
    ? { ink: (t: Theme) => t.cardInk, look: { size: 24, width: 2 } }
    : { ink: (t: Theme) => t.link, look: { size: 17, width: 3 } };

/** Google's groups stand 24 apart. On an iPhone the page's own space is enough. */
const UNDER = Platform.OS === 'android' ? 24 : 0;

/** The card one stretch of time is on: its name, and the arrows to those before and after it. */
export function StretchCard({
  name,
  steps,
  children,
}: {
  name: string;
  steps?: { earlier: (() => void) | null; later: (() => void) | null };
  children: ReactNode;
}) {
  const t = useTheme();
  const marginBottom = useSpaceTo(UNDER);
  const arrow = (label: 'Earlier' | 'Later', go: (() => void) | null) => (
    <Press
      accessibilityLabel={label}
      accessibilityState={{ disabled: !go }}
      disabled={!go}
      onPress={go ?? undefined}
      style={styles.arrow}
    >
      <Icon
        name="chev"
        flip={label === 'Earlier'}
        color={go ? ARROW.ink(t) : t.cardLine}
        {...ARROW.look}
      />
    </Press>
  );
  return (
    <Card style={{ marginBottom }}>
      <View style={styles.top}>
        {steps && arrow('Earlier', steps.earlier)}
        <Txt
          weight={600}
          color={t.cardInk}
          center
          accessibilityRole="header"
          style={styles.name}
        >
          {name}
        </Txt>
        {steps && arrow('Later', steps.later)}
      </View>
      {children}
    </Card>
  );
}

export const StretchBones = () => (
  <View style={styles.waiting}>
    <Bones label="Loading" heights={[34, 18, 96]} />
  </View>
);

export function StretchFailed({
  period,
  onRetry,
}: {
  period: EarningsPeriod;
  onRetry: () => void;
}) {
  const t = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={styles.failed}>
      <Txt color={t.cardQuiet} center>
        {`We couldn’t load this ${period}.`}
      </Txt>
      <TextButton label="Try again" onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', minHeight: TAP },
  name: { flex: 1 },
  arrow: {
    width: TAP,
    height: TAP,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // As tall as what comes, so what is under it stays where it is.
  waiting: { minHeight: 176 },
  failed: { minHeight: 176, alignItems: 'center', justifyContent: 'center' },
});
