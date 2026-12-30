import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { Pull } from './pull';
import { useTheme } from './theme';

/** A photo or a logo with a pencil: touching it asks where a new one comes from, or takes it away. */
export function PicturePull({
  what,
  has,
  busy,
  choose,
  take,
  remove,
  children,
}: {
  what: 'photo' | 'logo';
  /** There is one now. */
  has: boolean;
  busy: boolean;
  choose: () => void;
  take: () => void;
  /** None: it can only be changed. */
  remove?: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pull
      groups={[
        [
          { label: 'Choose photo', icon: 'photo', onPress: choose },
          { label: 'Take photo', icon: 'camera', onPress: take },
        ],
        has && remove
          ? [
              {
                label: `Remove ${what}`,
                icon: 'trash',
                bad: true,
                onPress: remove,
              },
            ]
          : [],
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          what === 'logo'
            ? 'Change your logo'
            : has
              ? 'Change photo'
              : 'Add a photo'
        }
        accessibilityState={{ busy }}
      >
        <View style={busy ? styles.sending : null}>{children}</View>
        <View style={[styles.pen, { backgroundColor: t.card }]}>
          {busy ? (
            <ActivityIndicator size="small" color={t.link} />
          ) : (
            <Icon name="pen" size={15} color={t.link} />
          )}
        </View>
      </Pressable>
    </Pull>
  );
}

const styles = StyleSheet.create({
  sending: { opacity: 0.5 },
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
