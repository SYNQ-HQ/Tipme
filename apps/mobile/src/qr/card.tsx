import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import type { HeartMood } from '@/components/dashboard-redesign/heart';
import { artTrouble, squareCardLines } from '@/lib/redesign-qr';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Heart } from '~/ui/heart';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const PAD = 14;

/** The code itself: a free style's vector, or the picture the server drew for a Pro design. */
export function CodePicture({ model, side }: { model: QrModel; side: number }) {
  const { design, art, paper, label, previewing, style } = model;
  const words = !design
    ? `QR code for ${label}, ${style.name} style`
    : previewing
      ? `Preview of the ${design.name} design. It doesn’t open your page.`
      : `QR code for ${label}, ${design.name} design`;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={words}
      style={[
        styles.code,
        { width: side, height: side, borderRadius: side * 0.07 },
      ]}
    >
      {design ? (
        <Image
          source={art.url ? { uri: art.url } : null}
          style={styles.fill}
          cachePolicy="none"
        />
      ) : (
        <SvgXml xml={paper.svg} width={side} height={side} />
      )}
    </View>
  );
}

/** The square card: "Scan to tip", the code, the username. The words can be left off. */
export function SquareCard({
  side,
  card,
  handle,
  lettered,
  flat = false,
  children,
}: {
  side: number;
  card: { card: string; text: string };
  handle: string;
  lettered: boolean;
  /** Square corners and no edge: the saved picture. */
  flat?: boolean;
  children: (side: number) => ReactNode;
}) {
  const at = squareCardLines(side, lettered);
  const line = (words: string, middle: number, size: number) => (
    <Txt
      center
      numberOfLines={1}
      maxFontSizeMultiplier={1}
      weight={700}
      color={card.text}
      style={{
        position: 'absolute',
        left: side * 0.03,
        right: side * 0.03,
        top: middle - size * 0.65,
        fontSize: size,
        lineHeight: size * 1.3,
        letterSpacing: -0.03 * size,
      }}
    >
      {words}
    </Txt>
  );
  return (
    <View
      style={[
        { width: side, height: side, backgroundColor: card.card },
        flat ? null : [styles.card, { borderRadius: side * 0.05 }],
      ]}
    >
      {at.scan !== null && line('Scan to tip', at.scan, side * 0.07)}
      <View style={{ position: 'absolute', left: at.code.x, top: at.code.y }}>
        {children(at.code.side)}
      </View>
      {/* A long username is smaller, and never cut. */}
      {at.name !== null &&
        line(
          `@${handle}`,
          at.name,
          side * Math.min(0.06, 0.92 / ((handle.length + 1) * 0.6)),
        )}
    </View>
  );
}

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
  const { design, art, redraw } = model;
  // The refusal being tried again: the heart is busy until a new answer replaces it.
  const [retried, setRetried] = useState<unknown>(null);
  // Never the page's own code while the campaign asked for is still being found.
  if (model.finding)
    return (
      <Said
        mood="busy"
        title="Finding that campaign"
        words="Hold on a moment."
      />
    );
  if (!design || art.ready) return null;
  if (!art.error || art.error === retried)
    return (
      <Said
        mood="busy"
        title={`Drawing ${design.name}`}
        words="Hold on a moment."
      />
    );
  const trouble = artTrouble(art.error.code, art.error.message, design.name);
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
          onPress={() => {
            setRetried(art.error);
            redraw();
          }}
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
  code: { overflow: 'hidden', backgroundColor: '#ffffff' },
  fill: { width: '100%', height: '100%' },
  card: { overflow: 'hidden', borderWidth: 1, borderColor: '#0000001a' },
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
