import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { artTrouble, squareCardLines } from '@/lib/redesign-qr';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { FONT, Txt } from '~/ui/type';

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
  corner = 0.05,
  children,
}: {
  side: number;
  card: { card: string; text: string };
  handle: string;
  lettered: boolean;
  /** Square corners and no edge: the saved picture. */
  flat?: boolean;
  /** How round its corners are, as a share of its side. */
  corner?: number;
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
        // The card is one picture everywhere: the website's letters, not the phone's.
        fontFamily: FONT[700],
        fontWeight: undefined,
      }}
    >
      {words}
    </Txt>
  );
  return (
    <View
      style={[
        { width: side, height: side, backgroundColor: card.card },
        flat ? null : [styles.card, { borderRadius: side * corner }],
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

/** What a code is waiting for, or what is wrong with it; null once it is here. */
export function useWait(model: QrModel) {
  const { design, art, redraw } = model;
  // The refusal being tried again: busy until a new answer replaces it.
  const [retried, setRetried] = useState<unknown>(null);
  // Never the page's own code while the campaign asked for is still being found.
  if (model.finding)
    return { busy: true, title: 'Finding that campaign' } as const;
  if (!design || art.ready) return null;
  const { error } = art;
  if (!error || error === retried)
    return { busy: true, title: `Drawing ${design.name}` } as const;
  return {
    busy: false,
    trouble: artTrouble(error.code, error.message, design.name),
    again: () => {
      setRetried(error);
      redraw();
    },
  } as const;
}

const styles = StyleSheet.create({
  code: { overflow: 'hidden', backgroundColor: '#ffffff' },
  fill: { width: '100%', height: '100%' },
  card: { overflow: 'hidden', borderWidth: 1, borderColor: '#0000001a' },
});
