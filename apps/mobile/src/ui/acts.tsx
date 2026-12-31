import { StyleSheet, View } from 'react-native';
import { Icon, type IconName } from './icon';
import { Press } from './press';
import { useBigWords, useTheme } from './theme';
import { Txt } from './type';

/** Two or three things to do with what stands over them, side by side; under each other when words are large. */
export function Acts({
  items,
}: {
  items: readonly {
    /** On it. */
    words: string;
    /** Read out, when that is more. */
    label?: string;
    icon: IconName;
    onPress?: () => void;
    disabled?: boolean;
  }[];
}) {
  const t = useTheme();
  const big = useBigWords();
  return (
    <View testID="acts" style={[styles.acts, big ? styles.over : null]}>
      {items.map(({ words, label = words, icon, onPress, disabled }) => {
        const ink = disabled ? t.cardQuiet : t.fillInk;
        return (
          <View key={label} style={big ? null : styles.part}>
            <Press
              accessibilityLabel={label}
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={onPress}
              ripple={ink}
              style={[
                styles.act,
                { backgroundColor: disabled ? `${t.ink}1a` : t.fill },
              ]}
            >
              <Icon name={icon} color={ink} size={20} />
              <Txt
                kind="card"
                color={ink}
                numberOfLines={1}
                maxFontSizeMultiplier={1.4}
                style={styles.words}
              >
                {words}
              </Txt>
            </Press>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  acts: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  over: { flexDirection: 'column' },
  part: { flex: 1 },
  act: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 56,
    padding: 8,
    borderRadius: 999,
  },
  words: { flexShrink: 1 },
});
