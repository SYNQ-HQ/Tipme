import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Icon, type IconName } from './icon';
import { buzz, Press } from './press';
import { BRAND, useTheme } from './theme';
import { Txt } from './type';

/** A picture's side in a row of them. */
export const SIDE = 84;
/** In a pane on an iPad the pictures stand three across and none slides away: how wide each is there. */
export const GridSide = createContext<number | null>(null);
export const useTileSide = (): number => useContext(GridSide) ?? SIDE;

/** The room at either end of a row. */
const EDGE = 11;
const GAP = 2;
/** How far along a row opens, so the chosen one is in sight: in the middle, unless the start or the end is nearer. */
export function startAt(
  chosen: number,
  count: number,
  step: number,
  room: number,
): number {
  const end = Math.max(0, count * step - GAP + 2 * EDGE - room);
  const at = EDGE + chosen * step;
  if (chosen < 0 || at + step <= room) return 0;
  return Math.min(end, at + step / 2 - room / 2);
}

/** A row that slides, one choice in it. It opens on the one chosen, and after that stays where it was left. */
export function SlideRow({
  label,
  size,
  children,
}: {
  label: string;
  /** How wide each is. */
  size: number;
  /** Each says it is the chosen one with `picked`. */
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const grid = useContext(GridSide) !== null;
  const all = Children.toArray(children);
  const chosen = all.findIndex(
    (one) => isValidElement<{ picked?: boolean }>(one) && one.props.picked,
  );
  const [start] = useState(() => ({
    x: startAt(chosen, all.length, size + GAP, width),
    y: 0,
  }));
  if (grid)
    return (
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={styles.grid}
      >
        {children}
      </View>
    );
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      contentOffset={start}
      style={styles.row}
      contentContainerStyle={styles.tiles}
    >
      {children}
    </ScrollView>
  );
}

/** Pictures to choose from, in a row that slides, with what kind they are above. */
export function TileRow({
  name,
  label = name ?? '',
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
      <SlideRow label={label} size={SIDE + 10}>
        {children}
      </SlideRow>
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
  const side = useTileSide();
  return (
    <Press
      accessibilityRole="radio"
      accessibilityState={{ checked: picked }}
      accessibilityLabel={label}
      onPress={() => {
        if (!picked) buzz.step();
        onPick();
      }}
      style={[styles.tile, { width: side + 10 }]}
    >
      <View
        style={[styles.ring, { borderColor: picked ? t.link : 'transparent' }]}
      >
        <View
          style={[
            styles.picture,
            { width: side, height: side, backgroundColor: ground },
          ]}
        >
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

/** A colour and its ring. */
const DOT = 46;
/** A row of colours that slides, each with its name for a screen reader. */
export function Dots({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={styles.part}>
      <Txt
        kind="small"
        weight={600}
        color={t.cardQuiet}
        accessibilityRole="header"
      >
        {name}
      </Txt>
      <SlideRow label={name} size={DOT}>
        {children}
      </SlideRow>
    </View>
  );
}
/** Two or three colours, at the right of what they colour: a row of a list. */
export function DotsRow({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={styles.dotsRow}>
      <Txt color={t.cardInk} style={styles.dotsName}>
        {name}
      </Txt>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={name}
        style={styles.dots}
      >
        {children}
      </View>
    </View>
  );
}
export function Dot({
  name,
  fill,
  icon,
  ink,
  picked,
  onPress,
}: {
  name: string;
  /** None to show: an icon stands for it. */
  fill: string | null;
  icon?: IconName;
  ink?: string;
  picked: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityRole="radio"
      accessibilityLabel={name}
      accessibilityState={{ checked: picked }}
      onPress={() => {
        if (!picked) buzz.step();
        onPress();
      }}
      style={[styles.dotRing, { borderColor: picked ? t.link : 'transparent' }]}
    >
      <View style={[styles.dot, { backgroundColor: fill ?? t.tile }]}>
        {icon ? (
          <Icon name={icon} color={t.ink} size={16} />
        ) : (
          picked && ink && <Icon name="check" color={ink} size={15} width={3} />
        )}
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  part: { gap: 4, marginTop: 14 },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingVertical: 3,
    paddingLeft: 16,
    // The ring round a colour brings the rest.
    paddingRight: 11,
  },
  dotsName: { flex: 1 },
  dots: { flexDirection: 'row' },
  dotRing: { padding: 2.5, borderWidth: 2.5, borderRadius: 24 },
  dot: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    // Black on a dark list and white on a light one still have an edge.
    borderColor: '#8e8e93',
  },
  row: { marginHorizontal: -16, flexGrow: 0 },
  tiles: { gap: GAP, paddingHorizontal: EDGE, paddingVertical: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  tile: { alignItems: 'center', gap: 2 },
  ring: { padding: 2.5, borderWidth: 2.5, borderRadius: 23 },
  picture: {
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
