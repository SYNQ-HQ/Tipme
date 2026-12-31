import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { useTheme } from './theme';

/** On the edge of a picture that can be changed: a pencil, or a plus while there is none; a wait while one is sent. */
export function Pen({ busy, adds = false }: { busy: boolean; adds?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.pen, { backgroundColor: t.card }]}>
      {busy ? (
        <ActivityIndicator size="small" color={t.link} />
      ) : (
        <Icon name={adds ? 'plus' : 'pen'} size={15} color={t.link} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pen: {
    position: 'absolute',
    right: -4,
    bottom: -2,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 0 0 0.5px #0000001f, 0 2px 8px #00000022',
  },
});
