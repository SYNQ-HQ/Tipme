import { useContext, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { PulledContext } from './held';
import { Pen } from './pen';
import { Pull } from './pull';
import { useTheme } from './theme';
import { Txt } from './type';

/** A photo or a logo with a pencil: touching it asks where a new one comes from, or takes it away. */
export function PicturePull({
  what,
  has,
  busy,
  choose,
  take,
  remove,
  under,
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
  /** Words below the picture that open it too: it is then a place for one that may be empty. */
  under?: string;
  children: ReactNode;
}) {
  const t = useTheme();
  const adds = under !== undefined && !has;
  const label =
    what === 'logo'
      ? adds
        ? 'Add a logo'
        : 'Change your logo'
      : has
        ? 'Change photo'
        : 'Add a photo';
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
        <View style={styles.picture}>
          <View style={busy ? styles.sending : null}>{children}</View>
          <Pen busy={busy} adds={adds} />
        </View>
        {under && (
          <Txt kind="small" weight={600} color={t.link} style={styles.under}>
            {under}
          </Txt>
        )}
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
  picture: { alignSelf: 'center' },
  sending: { opacity: 0.5 },
  under: { marginTop: 8, textAlign: 'center' },
});
