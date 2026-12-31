import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** The big number a look at money opens with. */
export function Total({
  children,
  testID,
}: {
  children: ReactNode;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Txt
      testID={testID}
      kind="big"
      color={t.cardInk}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.5}
    >
      {children}
    </Txt>
  );
}
/** Quieter words on a black card. */
export function CardQuiet({
  children,
  small = false,
}: {
  children: ReactNode;
  small?: boolean;
}) {
  const t = useTheme();
  return (
    <Txt
      kind={small ? 'small' : 'body'}
      color={t.cardQuiet}
      style={small ? styles.small : undefined}
    >
      {children}
    </Txt>
  );
}
export function ChartTitle({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt
      kind="card"
      color={t.cardInk}
      accessibilityRole="header"
      style={styles.chartTitle}
    >
      {children}
    </Txt>
  );
}

/** What it is, a line about it, and its value at the right. */
export function Fact({
  label,
  small,
  first = false,
  children,
}: {
  label: string;
  small?: ReactNode;
  first?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View
      accessible
      style={[
        styles.fact,
        first ? null : { borderTopWidth: 1, borderTopColor: t.cardLine },
      ]}
    >
      <View style={styles.grow}>
        <Txt kind="strong" color={t.cardInk}>
          {label}
        </Txt>
        {small ? (
          <Txt kind="tiny" color={t.cardQuiet}>
            {small}
          </Txt>
        ) : null}
      </View>
      <Txt weight={700} color={t.cardInk} style={styles.value}>
        {children}
      </Txt>
    </View>
  );
}
/** Plain sentences, one under the other. */
export function Facts({ children }: { children: ReactNode[] }) {
  const t = useTheme();
  return (
    <View style={styles.facts}>
      {children.map((fact, i) => (
        <Txt key={i} kind="small" weight={600} color={t.cardInk}>
          {'• '}
          {fact}
        </Txt>
      ))}
    </View>
  );
}

/** One part of a card that couldn't be read, with another try. */
export function PartFailed({
  words,
  onRetry,
}: {
  words: string;
  onRetry: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <View accessibilityLiveRegion="polite" style={styles.failed}>
      <CardQuiet>{words}</CardQuiet>
      <Button
        small
        kind="card"
        label="Try again"
        busy={busy}
        onPress={() => {
          setBusy(true);
          void onRetry().finally(() => setBusy(false));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  small: { marginTop: 12 },
  chartTitle: { marginTop: 14 },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 9,
  },
  grow: { flex: 1 },
  value: { maxWidth: '60%', textAlign: 'right' },
  facts: { gap: 8, marginTop: 14 },
  failed: { gap: 12, paddingTop: 16, alignItems: 'flex-start' },
});
