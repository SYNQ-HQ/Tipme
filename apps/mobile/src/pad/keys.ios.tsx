import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from '~/ui/icon';
import { Press } from '~/ui/press';
import { TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

// An iPad has no number pad of its own: its keyboard is as wide as the screen, and covers the sheet it types
// into. A page on a sheet draws the keys itself, under what they are for. Keys on a real keyboard still type.

/** What a key says to its field: a figure, a point, or null for the last one to go. */
type Said = (key: string | null) => void;
export interface KeyField {
  say: Said;
  point: boolean;
}
/** Where a page draws the keys of the field that is on it; null where the phone's own keyboard is right. */
export const KeysContext = createContext<
  ((field: KeyField | null) => void) | null
>(null);

/** For a field of figures: whether its keys are drawn on the page, so the phone's own must stay away. */
export function useKeys(said: Said, point = false): boolean {
  const host = useContext(KeysContext);
  const now = useRef(said);
  useEffect(() => {
    now.current = said;
  });
  const say = useCallback<Said>((key) => now.current(key), []);
  useEffect(() => {
    if (!host) return;
    host({ say, point });
    return () => host(null);
  }, [host, say, point]);
  return host !== null;
}

const ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
];
export function Keys({ field }: { field: KeyField }) {
  const { say, point } = field;
  return (
    <View testID="keys" style={styles.all}>
      {ROWS.map((row) => (
        <View key={row[0]} style={styles.row}>
          {row.map((one) => (
            <Key key={one} words={one} onPress={() => say(one)} />
          ))}
        </View>
      ))}
      <View style={styles.row}>
        {point ? (
          <Key words="." label="Point" onPress={() => say('.')} />
        ) : (
          <View style={styles.part} />
        )}
        <Key words="0" onPress={() => say('0')} />
        <Key label="Delete" onPress={() => say(null)} />
      </View>
    </View>
  );
}

function Key({
  words,
  label = words,
  onPress,
}: {
  /** None: the key that takes the last one away. */
  words?: string;
  label?: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <View style={styles.part}>
      <Press
        accessibilityLabel={label}
        onPress={onPress}
        give={0.97}
        style={[styles.key, words ? { backgroundColor: t.tile } : null]}
      >
        {words ? (
          <Txt maxFontSizeMultiplier={1.2} style={styles.figure}>
            {words}
          </Txt>
        ) : (
          <Icon name="delete" color={t.ink} size={24} />
        )}
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 6 },
  row: { flexDirection: 'row', gap: 6 },
  part: { flex: 1 },
  key: {
    height: TAP,
    borderRadius: 14,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  figure: { fontSize: 25, lineHeight: 32 },
});
