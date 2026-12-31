import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { useTheme } from './theme';

/** On the edge of a picture that can be changed: a pencil, and a wait while a new one is sent. */
export function Pen({ busy }: { busy: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.pen, { backgroundColor: t.lilac }]}>
      {busy ? (
        <ActivityIndicator size="small" color={t.lilacInk} />
      ) : (
        <Icon name="pen" size={18} color={t.lilacInk} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pen: {
    position: 'absolute',
    // Inside the picture's square: what is outside it, the button around it cuts off.
    right: 0,
    bottom: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
