import { StyleSheet, View } from 'react-native';
import type { BarAct } from './bar';
import { Icon } from './icon';
import { Press } from './press';
import { useTheme } from './theme';
import { Txt } from './type';

/** How much of a page's end it stands over: that much more room under the last row. */
export const FAB = 88;

/** What adds one more to a list: over its end, where a thumb is, and by its name. */
export function Fab({
  act: { label, onPress, disabled },
  bottom,
  side,
}: {
  act: BarAct;
  bottom: number;
  /** The room at each side of what is on the page: it ends in line with that. */
  side: number;
}) {
  const t = useTheme();
  const ink = disabled ? t.cardQuiet : t.lilacInk;
  return (
    <View
      testID="fab"
      style={[
        styles.fab,
        {
          bottom: bottom + 16,
          right: side,
          backgroundColor: disabled ? t.top : t.lilac,
          elevation: disabled ? 0 : 6,
        },
      ]}
    >
      <Press
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        ripple={ink}
        style={styles.press}
      >
        <Icon name="plus" color={ink} size={24} />
        <Txt weight={700} color={ink} maxFontSizeMultiplier={1.4}>
          {label}
        </Txt>
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  fab: { position: 'absolute', borderRadius: 16 },
  press: {
    minHeight: 56,
    borderRadius: 16,
    paddingLeft: 16,
    paddingRight: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
