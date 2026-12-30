import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { HeartMood } from '@/components/dashboard-redesign/heart';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Heart } from '~/ui/heart';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { useWait } from './square';

export { CodePicture, SquareCard } from './square';

const PAD = 14;

function Said({
  mood,
  title,
  words,
  children,
}: {
  mood: HeartMood;
  title: string;
  words: string;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={styles.said} accessibilityLiveRegion="polite">
      <Heart mood={mood} size={132} />
      <Txt kind="lead" color={t.sheetInk} center>
        {title}
      </Txt>
      <Txt color={t.sheetQuiet} center>
        {words}
      </Txt>
      {children}
    </View>
  );
}

/** While a design is drawn, or when it couldn't be; null once its picture is here. */
export function useCodeWait(model: QrModel): ReactNode {
  const wait = useWait(model);
  if (!wait) return null;
  if (wait.busy)
    return <Said mood="busy" title={wait.title} words="Hold on a moment." />;
  const { trouble, again } = wait;
  return (
    <Said mood={trouble.mood} title={trouble.title} words={trouble.words}>
      {trouble.photo && (
        <Button
          kind="purple"
          small
          style={styles.middle}
          label={trouble.photo}
          href="/dashboard/settings#photo"
        />
      )}
      {trouble.again && (
        <Button
          kind="purple"
          small
          style={styles.middle}
          label="Try again"
          onPress={again}
        />
      )}
    </Said>
  );
}

/** The grey square a code stands in, on a white panel, as wide as the panel. */
export function Stage({
  wait,
  children,
}: {
  wait: ReactNode;
  children: (side: number) => ReactNode;
}) {
  const { width } = useWindowDimensions();
  // The page's, the panel's and its own edges, until it has been measured.
  const [side, setSide] = useState(width - 2 * (16 + 24 + PAD));
  // A design that is here at once never flashes the heart.
  const waiting = wait !== null;
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(waiting), waiting ? 200 : 0);
    return () => clearTimeout(timer);
  }, [waiting]);
  return (
    <View
      style={[styles.stage, waiting ? styles.stageSaid : null]}
      onLayout={(event) =>
        setSide(Math.max(0, event.nativeEvent.layout.width - 2 * PAD))
      }
    >
      {waiting ? late && wait : children(Math.min(side, 460))}
    </View>
  );
}

const styles = StyleSheet.create({
  said: { alignItems: 'center', gap: 10, padding: 8 },
  middle: { alignSelf: 'center' },
  stage: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 260,
    padding: PAD,
    borderRadius: 20,
    backgroundColor: '#88888822',
  },
  stageSaid: { minHeight: 300 },
});
