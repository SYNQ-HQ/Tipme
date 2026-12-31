import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Button } from '~/ui/press';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { useWait } from './square';

export { CodePicture, SquareCard } from './square';
/** The big card's corners, as a share of its side. */
export const CORNER = 0.073;

/** While a design is drawn, or when it couldn't be; null once its picture is here. */
export function useCodeWait(model: QrModel): ReactNode {
  const t = useTheme();
  const wait = useWait(model);
  if (!wait) return null;
  if (wait.busy)
    return (
      <View
        style={styles.said}
        accessible
        accessibilityLabel={wait.title}
        accessibilityLiveRegion="polite"
      >
        <ActivityIndicator color={t.cardQuiet} />
        <Txt kind="small" color={t.cardQuiet} center>
          {wait.title}
        </Txt>
      </View>
    );
  const { trouble, again } = wait;
  return (
    <View style={styles.said} accessibilityLiveRegion="polite">
      <Txt kind="strong" color={t.cardInk} center>
        {trouble.title}
      </Txt>
      <Txt kind="small" color={t.cardQuiet} center>
        {trouble.words}
      </Txt>
      {trouble.photo && (
        <Button small label={trouble.photo} href="/dashboard/page" />
      )}
      {trouble.again && <Button small label="Try again" onPress={again} />}
    </View>
  );
}

/** Where a code stands: as wide as the page, and as tall while it is waited for. */
export function Stage({
  wait,
  tall,
  children,
}: {
  wait: ReactNode;
  /** How tall it is while waiting, when that isn't as tall as it is wide. */
  tall?: number;
  children: (side: number) => ReactNode;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const [side, setSide] = useState(width - 32);
  // In a column on an iPad it is narrower than that, from the first time it is drawn.
  const room = useRef<ComponentRef<typeof View>>(null);
  useLayoutEffect(
    () => room.current?.measure?.((_x, _y, wide) => wide && setSide(wide)),
    [],
  );
  // A design that is here at once never flashes a spinner.
  const waiting = wait !== null;
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(waiting), waiting ? 200 : 0);
    return () => clearTimeout(timer);
  }, [waiting]);
  return (
    <View
      ref={room}
      onLayout={(event) => setSide(event.nativeEvent.layout.width)}
      style={
        waiting && [
          styles.waiting,
          { minHeight: tall ?? side, backgroundColor: t.tile },
        ]
      }
    >
      {waiting ? late && wait : children(side)}
    </View>
  );
}

const styles = StyleSheet.create({
  said: { alignItems: 'center', gap: 10, padding: 24 },
  waiting: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.card,
  },
});
