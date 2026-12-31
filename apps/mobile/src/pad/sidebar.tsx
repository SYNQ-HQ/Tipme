import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Wordmark } from '~/ui/avatar';
import { Icon, type IconName } from '~/ui/icon';
import { DRAWN } from '~/ui/icon-drawn';
import { Dot } from '~/ui/parts';
import { IconButton, Press } from '~/ui/press';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { fixes, type Side } from './framing-props';
import type { Place } from './places';

/** The strip; with every place named; and called over a page. */
export const STRIP = 96;
export const OPENED = 260;
export const OVER = 300;

type Bar = Side & { onSide: () => void };

/** The same drawing in lines while a place isn't the open one, where there is one. */
const drawn = (icon: IconName, chosen: boolean): IconName => {
  const line = `${icon}Line`;
  return !chosen && line in DRAWN ? (line as IconName) : icon;
};

/** The places a phone has in its bar, one under the other, with the menu over them and the account under them. */
export function Strip({
  places,
  at,
  who,
  needsFix,
  onPlace,
  onAccount,
  onSide,
}: Bar) {
  const t = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  // What isn't in the strip is under one that is.
  const open =
    places.main.find((one) => one.href === at?.href) ??
    places.main.find((one) => one.tab === at?.tab);
  return (
    <View
      style={[
        styles.strip,
        { paddingTop: top + 4, paddingBottom: bottom + 12 },
      ]}
    >
      <IconButton icon="side" label="Open menu" onPress={onSide} />
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.places}
        showsVerticalScrollIndicator={false}
      >
        {places.main.map((place) => {
          const chosen = place === open;
          const fix = fixes(needsFix, place);
          return (
            <Press
              key={place.href}
              accessibilityRole="tab"
              accessibilityLabel={place.label}
              accessibilityState={{ selected: chosen }}
              accessibilityHint={fix ? 'Needs a look' : undefined}
              onPress={() => onPlace(place)}
              style={styles.place}
            >
              {/* Kept while it has no colour: a view Android makes only when the colour comes loses its round ends. */}
              <View
                testID="pill"
                collapsable={false}
                style={[
                  styles.pill,
                  chosen ? { backgroundColor: t.fill } : null,
                ]}
              >
                <Icon
                  name={drawn(place.icon, chosen)}
                  color={chosen ? t.fillInk : t.cardQuiet}
                  size={24}
                />
                {fix && (
                  <View style={styles.fix}>
                    <Dot label="Needs a look" />
                  </View>
                )}
              </View>
              <Txt
                kind="tiny"
                weight={chosen ? 800 : 600}
                color={chosen ? t.ink : t.cardQuiet}
                numberOfLines={1}
                maxFontSizeMultiplier={1.4}
                style={styles.name}
              >
                {place.label}
              </Txt>
            </Press>
          );
        })}
      </ScrollView>
      <Press
        accessibilityLabel="Your account"
        accessibilityState={{ selected: !at }}
        onPress={onAccount}
        style={[styles.me, at ? null : { borderWidth: 3, borderColor: t.link }]}
      >
        {who.mark}
      </Press>
    </View>
  );
}

/** Every place with its name. `over`: it covers a page, and has a cross. */
export function Opened({
  places,
  at,
  who,
  needsFix,
  onPlace,
  onAccount,
  onSide,
  over = false,
}: Bar & { over?: boolean }) {
  const t = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  const row = (place: Place) => {
    const chosen = place.href === at?.href;
    const fix = fixes(needsFix, place);
    return (
      <Press
        key={place.href}
        accessibilityLabel={place.label}
        accessibilityState={{ selected: chosen }}
        accessibilityHint={fix ? 'Needs a look' : undefined}
        onPress={() => onPlace(place)}
        style={[styles.row, chosen ? { backgroundColor: t.fill } : null]}
      >
        <Icon
          name={drawn(place.icon, chosen)}
          color={chosen ? t.fillInk : t.cardQuiet}
          size={24}
        />
        <Txt
          kind="card"
          color={chosen ? t.fillInk : t.ink}
          numberOfLines={2}
          style={styles.fill}
        >
          {place.label}
        </Txt>
        {fix && <Dot label="Needs a look" />}
      </Press>
    );
  };
  return (
    <View
      style={[
        styles.opened,
        { paddingTop: top + 8, paddingBottom: bottom + 12 },
      ]}
    >
      {over ? (
        <IconButton icon="x" label="Close menu" onPress={onSide} />
      ) : (
        <View style={styles.mark}>
          <Wordmark height={26} />
        </View>
      )}
      <ScrollView style={styles.fill} showsVerticalScrollIndicator={false}>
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
        accessibilityLabel={`Your account, ${who.name}`}
        accessibilityState={{ selected: !at }}
        onPress={onAccount}
        style={[
          styles.row,
          styles.who,
          at ? null : { backgroundColor: t.fill },
        ]}
      >
        {who.mark}
        <View style={styles.fill}>
          <Txt kind="card" color={at ? t.ink : t.fillInk} numberOfLines={1}>
            {who.name}
          </Txt>
          <Txt
            kind="tiny"
            color={at ? t.cardQuiet : t.fillInk}
            numberOfLines={1}
          >
            {who.small}
          </Txt>
        </View>
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: { flex: 1, alignItems: 'center' },
  places: { alignItems: 'center', gap: 8, paddingTop: 20, paddingBottom: 12 },
  place: {
    width: 80,
    minHeight: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: RADIUS.card,
  },
  pill: {
    width: 56,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.full,
  },
  fix: { position: 'absolute', top: 2, right: 10 },
  name: { textAlign: 'center' },
  me: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.full,
  },
  opened: { flex: 1, paddingHorizontal: 12 },
  mark: { paddingTop: 10, paddingBottom: 32, paddingHorizontal: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  more: { marginTop: 16, marginBottom: 8, marginHorizontal: 16 },
  who: { minHeight: 64, paddingVertical: 8, marginTop: 8 },
});
