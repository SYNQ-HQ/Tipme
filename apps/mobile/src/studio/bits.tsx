import { Image } from 'expo-image';
import { Children, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { StudioImage } from '@tipme/contracts';
import { usePrivatePhoto } from '@/lib/use-private-photo';
import { Icon, type IconName } from '~/ui/icon';
import { buzz, Press } from '~/ui/press';
import { BRAND, RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

// The small pieces Design my page is made of (dashboard-redesign-studio.css on the website).

/** Room for one sheet to slide away before another comes: a phone shows one at a time. */
export const SHEET_GONE_MS = 450;

export function Head({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt kind="panel" color={t.sheetInk} accessibilityRole="header">
      {children}
    </Txt>
  );
}
export function Sub({
  children,
  small = false,
}: {
  children: string;
  /** One of several under a larger heading. */
  small?: boolean;
}) {
  const t = useTheme();
  return (
    <Txt
      kind={small ? 'strong' : 'card'}
      color={t.sheetInk}
      accessibilityRole="header"
      style={small ? styles.subSmall : styles.sub}
    >
      {children}
    </Txt>
  );
}
export function Hint({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.sheetQuiet} style={styles.hint}>
      {children}
    </Txt>
  );
}
export const PillTag = ({ children }: { children: string }) => (
  <View style={styles.pro}>
    <Txt
      kind="label"
      weight={700}
      color={BRAND.white}
      style={styles.proWords}
      maxFontSizeMultiplier={1.4}
    >
      {children}
    </Txt>
  </View>
);
export const ProTag = () => <PillTag>Pro</PillTag>;

/** A round icon button that can be off and still be found: pressing it then says why, or nothing. */
export function IconAct({
  icon,
  label,
  onPress,
  off = false,
  turn = 0,
  on = 'sheet',
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  off?: boolean;
  /** Degrees: the arrow points up or down. */
  turn?: number;
  on?: 'sheet' | 'ground';
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      onPress={onPress}
      style={[
        styles.round,
        on === 'ground' ? { backgroundColor: t.tile } : null,
      ]}
    >
      <View
        style={[
          { transform: [{ rotate: `${turn}deg` }] },
          off ? styles.off : null,
        ]}
      >
        <Icon name={icon} color={on === 'ground' ? t.ink : t.sheetLink} />
      </View>
    </Press>
  );
}

const LEAST = 92;
const BETWEEN = 8;
/** Pictures to choose from, as many across as fit; the last row keeps their size. */
export function Tiles({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const [room, setRoom] = useState(280);
  const across = Math.max(2, Math.floor((room + BETWEEN) / (LEAST + BETWEEN)));
  const width = Math.floor((room - BETWEEN * (across - 1)) / across);
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      onLayout={(e) => setRoom(e.nativeEvent.layout.width)}
      style={styles.tiles}
    >
      {Children.map(children, (child) => (
        <View style={{ width }}>{child}</View>
      ))}
    </View>
  );
}

export function Tile({
  name,
  label = name,
  on,
  locked = false,
  height = 62,
  after,
  onPress,
  children,
}: {
  name: string;
  /** What a screen reader hears, when it is more than the name. */
  label?: string;
  on: boolean;
  /** Comes with Pro: pressing it says so. */
  locked?: boolean;
  height?: number;
  after?: ReactNode;
  onPress: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityRole="radio"
      accessibilityLabel={locked ? `${label}, comes with Pro` : label}
      accessibilityState={{ checked: on, disabled: locked }}
      onPress={() => {
        if (on) return;
        buzz.step();
        onPress();
      }}
      style={styles.tile}
    >
      <View
        style={[styles.ring, { borderColor: on ? t.sheetLink : 'transparent' }]}
      >
        <View style={[styles.picture, { height }]}>
          {children}
          {locked && (
            <View style={styles.lock}>
              <Icon name="lock" color={BRAND.white} size={13} width={2.5} />
            </View>
          )}
        </View>
      </View>
      <Txt
        kind="label"
        weight={700}
        color={t.sheetInk}
        center
        style={styles.tileName}
      >
        {name}
      </Txt>
      {after}
    </Press>
  );
}

/** A row of colours, each with its name for a screen reader, that wraps. */
export const Colours = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <View
    accessibilityRole="radiogroup"
    accessibilityLabel={label}
    style={styles.colours}
  >
    {children}
  </View>
);

/** One colour (`fill`), or words where there is none to show. */
export function Swatch({
  name,
  fill,
  ink,
  icon,
  words,
  on,
  off = false,
  onPress,
}: {
  name: string;
  fill?: string;
  /** A tick on `fill` in this colour; without it the ring alone says which is chosen. */
  ink?: string;
  icon?: IconName;
  words?: string;
  on: boolean;
  off?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityRole="radio"
      accessibilityLabel={name}
      accessibilityState={{ checked: on, disabled: off }}
      onPress={() => {
        if (!on && !off) buzz.step();
        onPress();
      }}
      style={[styles.swatch, { borderColor: on ? t.sheetLink : 'transparent' }]}
    >
      {fill ? (
        <View style={[styles.dot, { backgroundColor: fill }]}>
          {on && ink && <Icon name="check" color={ink} width={3} />}
        </View>
      ) : (
        <View style={[styles.wordy, { backgroundColor: t.sheetTile }]}>
          {icon && <Icon name={icon} color={t.sheetInk} size={18} />}
          <Txt kind="small" weight={700} color={t.sheetInk}>
            {words}
          </Txt>
        </View>
      )}
    </Press>
  );
}
/** A photo's small square, from the owner's own route. */
export function Thumb({
  imageId,
  images,
  size = 64,
  style,
}: {
  imageId: string;
  images: readonly StudioImage[];
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const image = images.find((one) => one.imageId === imageId);
  const photo = usePrivatePhoto(
    image?.path ?? null,
    `${image?.path ?? ''}/square-480`,
  );
  return (
    <View
      style={[
        styles.thumb,
        { width: size, height: size, backgroundColor: t.sheetTile },
        style,
      ]}
    >
      {photo.state === 'ready' && (
        <Image
          source={photo.url}
          contentFit="cover"
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sub: { marginTop: 24 },
  subSmall: { marginTop: 16 },
  hint: { marginTop: 4 },
  pro: {
    alignSelf: 'center',
    paddingHorizontal: 8,
    borderRadius: RADIUS.full,
    backgroundColor: BRAND.purple,
  },
  proWords: { lineHeight: 20 },
  round: {
    width: TAP,
    height: TAP,
    borderRadius: TAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  off: { opacity: 0.35 },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: BETWEEN,
    rowGap: 12,
    marginTop: 12,
  },
  tile: { gap: 3 },
  ring: { borderWidth: 3, borderRadius: 20, padding: 3 },
  picture: {
    overflow: 'hidden',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#88888855',
  },
  lock: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.black,
  },
  tileName: { paddingBottom: 1 },
  colours: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 10 },
  swatch: { borderWidth: 3, borderRadius: RADIUS.full, padding: 3 },
  dot: {
    width: TAP,
    height: TAP,
    borderRadius: TAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#88888866',
  },
  wordy: {
    minHeight: TAP,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    borderRadius: RADIUS.full,
  },
  thumb: { overflow: 'hidden', borderRadius: 12 },
});
