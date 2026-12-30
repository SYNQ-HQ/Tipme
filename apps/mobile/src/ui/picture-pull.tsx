import { useContext, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { PulledContext } from './held';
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
  const label =
    what === 'logo' ? 'Change your logo' : has ? 'Change photo' : 'Add a photo';
  return (
    <Pull
      label={label}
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
      <Touched label={label} busy={busy}>
        <View style={busy ? styles.sending : null}>{children}</View>
        <View style={[styles.pen, { backgroundColor: t.card }]}>
          {busy ? (
            <ActivityIndicator size="small" color={t.link} />
          ) : (
            <Icon name="pen" size={15} color={t.link} />
          )}
        </View>
      </Touched>
    </Pull>
  );
}

/** On Android the menu around it is the button (pull.tsx). */
function Touched({
  label,
  busy,
  children,
}: {
  label: string;
  busy: boolean;
  children: ReactNode;
}) {
  if (useContext(PulledContext)) return <View>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy }}
    >
      {children}
    </Pressable>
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
