import { GlassView } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useMaterial } from '~/ui/glass';
import { Icon, type IconName } from '~/ui/icon';
import { Dot } from '~/ui/parts';
import { IconButton, Press } from '~/ui/press';
import { BRAND, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { Place, Places } from './places';

/** Whose places these are: at the foot of the sidebar, and at the end of the bar at the top. */
export interface Who {
  name: string;
  small: string;
  mark: ReactNode;
}
interface Bar {
  places: Places;
  /** The place that is open; null in the account. */
  at: Place | null;
  who: Who;
  needsFix: ReadonlySet<string>;
  onPlace: (place: Place) => void;
  onAccount: () => void;
  onSide: () => void;
}

/** One sheet of glass, standing still under the finger; solid where the phone asks for less see-through. */
function Surface({
  tint,
  dark = false,
  solid = false,
  style,
  children,
}: {
  tint: string;
  /** Over purple, the light kind of glass turns pink. */
  dark?: boolean;
  /** Words are read on it: only a hint of what is behind shows. */
  solid?: boolean;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const t = useTheme();
  return useMaterial() === 'glass' ? (
    <GlassView
      glassEffectStyle="regular"
      colorScheme={dark || t.dark ? 'dark' : 'light'}
      tintColor={tint}
      style={style}
    >
      {solid && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />
      )}
      {children}
    </GlassView>
  ) : (
    <View style={[style, { backgroundColor: t.card }]}>{children}</View>
  );
}

const fixes = (needsFix: ReadonlySet<string>, place: Place) =>
  needsFix.has(place.href) ||
  (place.href === '/dashboard' && needsFix.has('/dashboard/withdraw'));

/** Every place, one under the other. Search is first and the account last, as the iPad's own apps have them. */
export function Sidebar({
  places,
  at,
  who,
  needsFix,
  onPlace,
  onAccount,
  onSide,
  width,
}: Bar & { width: number }) {
  const t = useTheme();
  const row = (place: Place) => (
    <Row
      key={place.href}
      icon={place.icon}
      label={place.label}
      chosen={place.href === at?.href}
      fix={fixes(needsFix, place)}
      onPress={() => onPlace(place)}
    />
  );
  return (
    <Surface solid tint={t.side} style={[styles.side, { width }]}>
      <View style={styles.top}>
        <IconButton plain icon="side" label="Hide sidebar" onPress={onSide} />
      </View>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
      >
        {places.find && (
          <Find
            chosen={places.find.href === at?.href}
            onPress={() => places.find && onPlace(places.find)}
          />
        )}
        {places.main.map(row)}
        {places.more.length > 0 && (
          <Txt
            kind="label"
            color={t.cardQuiet}
            accessibilityRole="header"
            style={styles.more}
          >
            More
          </Txt>
        )}
        {places.more.map(row)}
      </ScrollView>
      <Press
        give={0.99}
        accessibilityLabel={`Your account, ${who.name}`}
        accessibilityState={{ selected: !at }}
        onPress={onAccount}
        style={[styles.who, at ? null : { backgroundColor: t.chosen }]}
      >
        {who.mark}
        <View style={styles.fill}>
          <Txt kind="strong" numberOfLines={1}>
            {who.name}
          </Txt>
          <Txt
            kind="tiny"
            color={at ? t.cardQuiet : t.chosenQuiet}
            numberOfLines={1}
          >
            {who.small}
          </Txt>
        </View>
      </Press>
    </Surface>
  );
}

function Row({
  icon,
  label,
  chosen,
  fix,
  onPress,
}: {
  icon: IconName;
  label: string;
  chosen: boolean;
  fix: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      give={0.99}
      accessibilityLabel={label}
      accessibilityState={{ selected: chosen }}
      accessibilityHint={fix ? 'Needs a look' : undefined}
      onPress={onPress}
      style={[styles.row, chosen ? { backgroundColor: t.chosen } : null]}
    >
      <View style={styles.icon}>
        <Icon name={icon} color={t.link} size={20} />
      </View>
      <Txt
        weight={chosen ? 600 : undefined}
        numberOfLines={2}
        style={styles.fill}
      >
        {label}
      </Txt>
      {fix && <Dot label="Needs a look" />}
    </Press>
  );
}

const Find = ({
  chosen,
  onPress,
}: {
  chosen: boolean;
  onPress: () => void;
}) => {
  const t = useTheme();
  const ink = chosen ? t.ink : t.cardQuiet;
  return (
    <Press
      give={0.99}
      accessibilityLabel="Search"
      accessibilityState={{ selected: chosen }}
      onPress={onPress}
      style={[
        styles.row,
        styles.find,
        { backgroundColor: chosen ? t.tileOn : t.tile },
      ]}
    >
      <Icon name="search" color={ink} size={17} />
      <Txt color={ink} weight={chosen ? 600 : undefined}>
        Search
      </Txt>
    </Press>
  );
};

/** The four places, Search and the account in a bar: an upright iPad, or a sidebar that was put away. */
export function TopBar({
  places,
  at,
  who,
  needsFix,
  onPlace,
  onAccount,
  onSide,
  white,
  windowed,
  bell,
}: Bar & {
  /** The app is in a window of its own. */
  windowed: boolean;
  /** Purple is behind it. */
  white: boolean;
  bell: ReactNode;
}) {
  const t = useTheme();
  const ink = white ? BRAND.white : t.ink;
  const lit = white ? '#ffffff33' : t.tile;
  const glass = white ? '#ffffff30' : t.floating;
  return (
    <View
      testID="top-bar"
      style={[styles.bar, windowed ? styles.windowed : null]}
    >
      <View style={styles.end}>
        <Surface dark={white} tint={glass} style={styles.round}>
          <IconButton
            plain
            icon="side"
            label="Show sidebar"
            color={ink}
            onPress={onSide}
          />
        </Surface>
      </View>
      <Surface dark={white} tint={glass} style={styles.places}>
        {places.main.map((place) => {
          const chosen = place.href === at?.href;
          return (
            <Press
              key={place.href}
              accessibilityLabel={place.label}
              accessibilityState={{ selected: chosen }}
              accessibilityHint={
                fixes(needsFix, place) ? 'Needs a look' : undefined
              }
              onPress={() => onPlace(place)}
              style={[styles.place, chosen ? { backgroundColor: lit } : null]}
            >
              <Txt
                weight={chosen ? 600 : undefined}
                color={chosen && !white ? t.link : ink}
                numberOfLines={1}
                style={styles.name}
                maxFontSizeMultiplier={1.25}
              >
                {place.label}
              </Txt>
              {fixes(needsFix, place) && <Dot label="Needs a look" />}
            </Press>
          );
        })}
        {places.find && (
          <Press
            accessibilityLabel="Search"
            accessibilityState={{ selected: places.find.href === at?.href }}
            onPress={() => places.find && onPlace(places.find)}
            style={[
              styles.place,
              places.find.href === at?.href ? { backgroundColor: lit } : null,
            ]}
          >
            <Icon name="search" color={ink} size={18} />
          </Press>
        )}
      </Surface>
      <View style={[styles.end, styles.last]}>
        {bell}
        <Press
          accessibilityLabel="Your account"
          accessibilityState={{ selected: !at }}
          onPress={onAccount}
          style={styles.me}
        >
          {who.mark}
        </Press>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  side: {
    flex: 1,
    borderRadius: 28,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  top: { alignItems: 'flex-end', paddingTop: 8, paddingHorizontal: 10 },
  list: { paddingHorizontal: 10, paddingBottom: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TAP,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderCurve: 'continuous',
  },
  icon: { width: 24, alignItems: 'center' },
  find: { borderRadius: 99, marginBottom: 10, gap: 10 },
  more: { marginTop: 16, marginBottom: 4, marginHorizontal: 12 },
  who: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
    margin: 8,
    marginTop: 0,
    padding: 8,
    borderRadius: 20,
    borderCurve: 'continuous',
  },
  bar: {
    position: 'absolute',
    top: 32,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  // Clear of the buttons that close and size the window.
  windowed: { top: 8, left: 92 },
  end: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  last: { justifyContent: 'flex-end' },
  round: { borderRadius: TAP / 2 },
  places: {
    flexDirection: 'row',
    flexShrink: 1,
    borderRadius: TAP / 2,
    paddingHorizontal: 2,
  },
  place: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexShrink: 1,
    minWidth: TAP,
    height: TAP,
    paddingHorizontal: 18,
    borderRadius: TAP / 2,
  },
  name: { flexShrink: 1 },
  me: {
    width: TAP,
    height: TAP,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
