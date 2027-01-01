import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '~/ui/icon';
import { Button, Pair } from '~/ui/press';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** A quiet card with one thing to say, and two ways to answer it: "Not now", or doing it. */
export function AskCard({
  icon,
  title,
  body,
  yes,
  onNotNow,
  testID,
}: {
  icon: IconName;
  title: ReactNode;
  body: ReactNode;
  yes: { label: string; href?: string; onPress?: () => void; busy?: boolean };
  onNotNow: () => void;
  testID: string;
}) {
  const t = useTheme();
  return (
    <View testID={testID} style={[styles.card, { backgroundColor: t.card }]}>
      <Icon name={icon} color={t.link} size={22} />
      <View style={styles.grow}>
        <Txt kind="strong" color={t.cardInk}>
          {title}
        </Txt>
        <Txt kind="small" color={t.cardQuiet}>
          {body}
        </Txt>
        {Platform.OS === 'android' ? (
          <View style={styles.acts}>
            <Button small label="Not now" kind="plain" onPress={onNotNow} />
            <Button small {...yes} />
          </View>
        ) : (
          <Pair style={styles.two}>
            <Button full label="Not now" kind="quiet" onPress={onNotNow} />
            <Button full {...yes} />
          </Pair>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: 26,
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: RADIUS.notice,
    borderCurve: 'continuous',
  },
  grow: { flex: 1, minWidth: 0 },
  two: { marginTop: 12 },
  // Android's cards keep their answers at the end, each as wide as its words.
  acts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 12,
  },
});
