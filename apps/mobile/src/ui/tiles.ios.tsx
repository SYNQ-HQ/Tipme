import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { buzz, Press } from './press';
import { BRAND, useTheme } from './theme';
import { Txt } from './type';

/** A picture's side in a row of them. */
export const SIDE = 84;

/** Pictures to choose from, in a row that slides, with what kind they are above. */
export function TileRow({
  name,
  label = name,
  children,
}: {
  name?: string;
  label?: string;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={styles.part}>
      {name && (
        <Txt
          kind="small"
          weight={600}
          color={t.cardQuiet}
          accessibilityRole="header"
        >
          {name}
        </Txt>
      )}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={styles.row}
        contentContainerStyle={styles.tiles}
      >
        {children}
      </ScrollView>
    </View>
  );
}

/** One of them: a purple ring when it is the one chosen. */
export function Tile({
  name,
  label = name,
  picked,
  onPick,
  ground = BRAND.white,
  locked = false,
  children,
}: {
  name: string;
  /** What a screen reader hears, when it is more than the name. */
  label?: string;
  picked: boolean;
  onPick: () => void;
  ground?: string;
  /** Comes with Pro: pressing it says so. */
  locked?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityRole="radio"
      accessibilityState={{ checked: picked }}
      accessibilityLabel={label}
      onPress={() => {
        if (!picked) buzz.step();
        onPick();
      }}
      style={styles.tile}
    >
      <View
        style={[styles.ring, { borderColor: picked ? t.link : 'transparent' }]}
      >
        <View style={[styles.picture, { backgroundColor: ground }]}>
          {children}
          {locked && (
            <View style={styles.lock}>
              <Icon name="lock" color={BRAND.white} size={11} />
            </View>
          )}
        </View>
      </View>
      <Txt
        kind="tiny"
        weight={picked ? 600 : undefined}
        color={t.cardInk}
        center
        numberOfLines={2}
        maxFontSizeMultiplier={1.4}
      >
        {name}
      </Txt>
    </Press>
  );
}

const styles = StyleSheet.create({
  part: { gap: 4, marginTop: 14 },
  row: { marginHorizontal: -16, flexGrow: 0 },
  tiles: { gap: 2, paddingHorizontal: 11, paddingVertical: 2 },
  tile: { width: SIDE + 10, alignItems: 'center', gap: 2 },
  ring: { padding: 2.5, borderWidth: 2.5, borderRadius: 23 },
  picture: {
    width: SIDE,
    height: SIDE,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#0000002e',
  },
  lock: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000000b3',
  },
});
