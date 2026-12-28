import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { HeartMood } from '@/components/dashboard-redesign/heart';
import { Wordmark } from '~/ui/avatar';
import { Heart } from '~/ui/heart';
import { Icon } from '~/ui/icon';
import { Bones } from '~/ui/parts';
import { Press, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

// The website's join pages (components/pub/join-*.tsx, pub.css) as the phone draws them.

/** The ground, the logo, and one card in the middle. */
export function JoinScreen({
  testID,
  back = false,
  root = true,
  children,
}: {
  testID: string;
  back?: boolean;
  /** Off where the phone's own bar stands above it. */
  root?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  const router = useRouter();
  return (
    <Screen
      root={root && 'alone'}
      testID={testID}
      top={
        <View style={styles.top}>
          {back && (
            <Press
              accessibilityLabel="Back"
              onPress={() =>
                router.canGoBack()
                  ? router.back()
                  : router.replace('/start' as never)
              }
              style={styles.back}
            >
              <Icon name="chev" color={t.ink} size={24} flip />
            </Press>
          )}
          <Wordmark />
        </View>
      }
    >
      <View style={styles.middle}>{children}</View>
    </Screen>
  );
}

/**
 * The white card, with the heart peeking over its edge. No `peek` where someone is locked out, paused or
 * about to lose something: a face there could look careless. `inside`: a short card with nothing to fill
 * in, where the heart is the picture.
 */
export function JoinCard({
  peek,
  inside,
  children,
}: {
  peek?: HeartMood | null;
  inside?: HeartMood;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={styles.join}>
      {peek && !inside && (
        <View style={styles.peek}>
          <View style={styles.circle}>
            <Heart mood={peek} size={108} />
          </View>
        </View>
      )}
      <View style={[styles.card, { backgroundColor: t.sheet }]}>
        {inside && (
          <View style={styles.inside}>
            <Heart mood={inside} size={128} />
          </View>
        )}
        {children}
      </View>
    </View>
  );
}

export function JoinTitle({
  children,
  center = false,
}: {
  children: string;
  center?: boolean;
}) {
  const t = useTheme();
  return (
    <Txt
      kind="title"
      color={t.sheetInk}
      center={center}
      accessibilityRole="header"
      style={styles.title}
    >
      {children}
    </Txt>
  );
}

export function JoinLede({
  children,
  center = false,
}: {
  children: ReactNode;
  center?: boolean;
}) {
  const t = useTheme();
  return (
    <Txt
      color={t.sheetQuiet}
      center={center}
      accessibilityLiveRegion="polite"
      style={styles.lede}
    >
      {children}
    </Txt>
  );
}

export function JoinHint({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt kind="tiny" weight={600} color={t.sheetQuiet} center>
      {children}
    </Txt>
  );
}

/** Buttons under a form, 8 apart. */
export const JoinActs = ({ children }: { children: ReactNode }) => (
  <View style={styles.acts}>{children}</View>
);

/** Small ways on, side by side while they fit. */
export const JoinLinks = ({ children }: { children: ReactNode }) => (
  <View style={styles.links}>{children}</View>
);

/** "Have a page? Sign in". */
export function JoinSwitch({
  before,
  label,
  href,
}: {
  before?: string;
  label: string;
  href: string;
}) {
  const t = useTheme();
  return (
    <View style={styles.switch}>
      {before && <Txt color={t.sheetQuiet}>{before}</Txt>}
      <TextButton label={label} href={href} color={t.sheetInk} />
    </View>
  );
}

/** What went wrong (`bad`) or what to know (`info`). */
export function JoinNote({
  tone,
  title,
  children,
}: {
  tone: 'bad' | 'info';
  title?: string;
  children: string;
}) {
  const t = useTheme();
  const dark = t.look === 'dark';
  const ink = tone === 'bad' ? (dark ? '#ff9b93' : '#b3261e') : t.sheetInk;
  const ground = tone === 'bad' ? (dark ? '#3a1c1c' : '#fdeceb') : t.sheetTile;
  return (
    <View
      accessible
      accessibilityLiveRegion={tone === 'bad' ? 'assertive' : 'polite'}
      style={[styles.note, { backgroundColor: ground }]}
    >
      <Icon name={tone === 'bad' ? 'warn' : 'info'} color={ink} />
      <View style={styles.grow}>
        {title && (
          <Txt kind="strong" color={ink}>
            {title}
          </Txt>
        )}
        <Txt kind="small" weight={600} color={ink}>
          {children}
        </Txt>
      </View>
    </View>
  );
}

/** Where someone is in a short flow: the bars are drawn, the step's name is read out. */
export function JoinSteps({
  label,
  steps,
  current,
}: {
  label: string;
  steps: readonly string[];
  current: number;
}) {
  const t = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}. Step ${current + 1} of ${steps.length}: ${steps[current] ?? ''}`}
      style={styles.steps}
    >
      {steps.map((step, i) => (
        <View
          key={step}
          style={[
            styles.bar,
            {
              backgroundColor:
                i <= current
                  ? t.look === 'dark'
                    ? BRAND.pale
                    : BRAND.purple
                  : t.sheetLine,
            },
          ]}
        />
      ))}
    </View>
  );
}

/** The card while something is still being read. */
export const JoinWait = ({ label }: { label: string }) => (
  <JoinCard>
    <Bones heights={[34, 54, 56]} label={label} on="sheet" />
  </JoinCard>
);

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: TAP },
  back: {
    width: TAP,
    height: TAP,
    marginLeft: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  middle: { flexGrow: 1, justifyContent: 'center', paddingVertical: 8 },
  join: { width: '100%', maxWidth: 460, alignSelf: 'center' },
  peek: {
    height: 92,
    overflow: 'hidden',
    alignItems: 'center',
  },
  circle: {
    width: 132,
    height: 132,
    borderRadius: 66,
    alignItems: 'center',
    paddingTop: 9,
    backgroundColor: BRAND.moment,
  },
  card: {
    paddingVertical: 26,
    paddingHorizontal: 24,
    borderRadius: 32,
    borderCurve: 'continuous',
  },
  inside: { alignItems: 'center', marginBottom: 6 },
  title: { fontSize: 30, lineHeight: 34 },
  lede: { marginTop: 6 },
  acts: { gap: 8, marginTop: 18 },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 20,
    marginTop: 6,
  },
  switch: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: 6,
    marginTop: 4,
  },
  note: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: RADIUS.field,
  },
  grow: { flex: 1, minWidth: 0 },
  steps: { flexDirection: 'row', gap: 5, marginBottom: 18 },
  bar: { flex: 1, height: 5, borderRadius: 3 },
});
