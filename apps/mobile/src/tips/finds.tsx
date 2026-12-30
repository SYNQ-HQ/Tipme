import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import type { BarAct } from '~/ui/bar';
import { Leaves } from '~/ui/leaves';

const Opens = createContext<BarAct | null>(null);
/** The button in a list's bar that searches it (list-screen.tsx). */
export const useFinds = (): BarAct | null => useContext(Opens);

/**
 * A list that can be searched from its own bar: the search stands in its place until it is left, and the list is
 * still there under it, where it was.
 */
export function Finds({
  label,
  find,
  children,
}: {
  /** "Search tips". */
  label: string;
  find: ReactNode;
  children: ReactNode;
}) {
  const [on, setOn] = useState(false);
  const opens = useMemo<BarAct>(
    () => ({ label, icon: 'search', onPress: () => setOn(true) }),
    [label],
  );
  return (
    <View style={styles.fill}>
      <View
        style={styles.fill}
        aria-hidden={on}
        importantForAccessibility={on ? 'no-hide-descendants' : 'auto'}
      >
        <Opens value={opens}>{children}</Opens>
      </View>
      {on && (
        <Animated.View
          entering={FadeIn.duration(150)}
          exiting={FadeOut.duration(120)}
          style={StyleSheet.absoluteFill}
        >
          <Leaves value={() => setOn(false)}>{find}</Leaves>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
