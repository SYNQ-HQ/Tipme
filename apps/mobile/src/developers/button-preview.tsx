import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { EmbedColour } from '@tipme/contracts/tip-link';
import { nairaLabel } from '@/components/embed/embed-pieces';
import { Wordmark } from '~/ui/avatar';
import { BRAND } from '~/ui/theme';
import { MONEY_FONT, Txt } from '~/ui/type';

// The tip button, badge and card as a website shows them (app/embed/embed.css), for the preview: the
// same sizes and colours, and nothing in it can be pressed.

const COLOURS: Record<EmbedColour, { bg: string; ink: string; edge: string }> =
  {
    purple: { bg: BRAND.purple, ink: BRAND.white, edge: BRAND.white },
    black: { bg: BRAND.black, ink: BRAND.white, edge: BRAND.white },
    white: { bg: BRAND.white, ink: BRAND.black, edge: BRAND.black },
  };

const Heart = ({ color }: { color: string }) => (
  <Svg width={18} height={18} viewBox="0 0 24 24">
    <Path
      fill={color}
      d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.1 5.3 3 1.7-1.9 3.2-3 5.3-3 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z"
    />
  </Svg>
);

export function PreviewButton({
  label,
  colour,
}: {
  label: string;
  colour: EmbedColour;
}) {
  const { bg, ink, edge } = COLOURS[colour];
  return (
    <View style={[styles.button, { backgroundColor: bg, borderColor: edge }]}>
      <Heart color={ink} />
      <Txt weight={700} color={ink} style={styles.shrink}>
        {label}
      </Txt>
    </View>
  );
}

export function PreviewBadge({ colour }: { colour: EmbedColour }) {
  const { bg, ink, edge } = COLOURS[colour];
  return (
    <View
      style={[
        styles.button,
        styles.badge,
        { backgroundColor: bg, borderColor: edge },
      ]}
    >
      <Heart color={ink} />
      <Txt kind="small" weight={700} color={ink} style={styles.shrink}>
        Tip on{' '}
        <Txt kind="small" weight={800} color={ink}>
          tipme
        </Txt>
      </Txt>
    </View>
  );
}

/** The card, in the look websites show now (`fresh`: the redesigned tip page's). */
export function PreviewCard({
  name,
  handle,
  photo,
  amountsMinor,
  startMinor,
  night,
  fresh,
}: {
  name: string;
  handle: string;
  photo: string | null;
  amountsMinor: number[];
  startMinor: number;
  night: boolean;
  fresh: boolean;
}) {
  const ink = night ? BRAND.white : BRAND.black;
  const c = fresh
    ? night
      ? { card: '#1b1a20', in: '#2b2932', quiet: '#c9c4d6', chip: '#3d3a47' }
      : { card: '#e7dbff', in: '#ffffff', quiet: '#4a4358', chip: '#f1eefb' }
    : night
      ? { card: '#171717', in: '#171717', quiet: '#c9c6c0', chip: '#262626' }
      : { card: '#ffffff', in: '#ffffff', quiet: '#45423d', chip: '#f4f2ee' };
  // Four sit two by two; up to three in one row.
  const across =
    amountsMinor.length <= 3
      ? amountsMinor.length
      : Math.ceil(amountsMinor.length / 2);
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: c.card },
        fresh
          ? null
          : {
              borderWidth: 1.5,
              borderColor: night ? '#ffffff38' : '#0b0b0b29',
            },
      ]}
    >
      <View style={styles.who}>
        <View style={styles.face}>
          {photo ? (
            <Image source={photo} style={styles.photo} contentFit="cover" />
          ) : (
            <Txt
              kind="lead"
              color={BRAND.white}
              maxFontSizeMultiplier={1}
              style={styles.letter}
            >
              {(Array.from(name.trim())[0] ?? '').toUpperCase()}
            </Txt>
          )}
        </View>
        <View style={styles.shrink}>
          <Txt kind="card" weight={600} color={ink} numberOfLines={1}>
            {name}
          </Txt>
          <Txt kind="small" color={c.quiet} numberOfLines={1}>
            {`@${handle}`}
          </Txt>
        </View>
      </View>
      <View style={[styles.inside, { backgroundColor: c.in }]}>
        <Txt color={ink}>Liked this? Say thanks with a tip.</Txt>
        <View style={styles.chips}>
          {amountsMinor.map((minor) => {
            const on = minor === startMinor;
            return (
              <View
                key={minor}
                style={[
                  styles.chip,
                  {
                    flexBasis: `${Math.floor(100 / across) - 4}%`,
                    backgroundColor: on ? ink : c.chip,
                  },
                ]}
              >
                <Txt
                  kind="small"
                  center
                  color={on ? c.in : ink}
                  style={styles.money}
                >
                  {nairaLabel(minor)}
                </Txt>
              </View>
            );
          })}
        </View>
        <View style={[styles.button, styles.wide]}>
          <Heart color={BRAND.white} />
          <Txt color={BRAND.white} style={styles.money}>
            {`Tip ${nairaLabel(startMinor)}`}
          </Txt>
        </View>
      </View>
      <View style={styles.foot}>
        <Txt kind="label" weight={500} color={c.quiet} style={styles.shrink}>
          Opens TipMe in a new window.
        </Txt>
        <Wordmark
          height={16}
          ink={ink}
          accent={night ? BRAND.pale : BRAND.purple}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 52,
    paddingHorizontal: 24,
    paddingVertical: 8,
    borderWidth: 2,
    borderRadius: 999,
    backgroundColor: BRAND.purple,
  },
  badge: { minHeight: 48, paddingHorizontal: 14, borderRadius: 14 },
  wide: { borderWidth: 0, minHeight: 48 },
  shrink: { flexShrink: 1 },
  card: {
    width: '100%',
    maxWidth: 360,
    padding: 6,
    borderRadius: 28,
    borderCurve: 'continuous',
  },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  face: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: BRAND.purple,
  },
  photo: { width: 48, height: 48 },
  letter: { lineHeight: 30 },
  inside: { gap: 12, padding: 14, borderRadius: 22 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexGrow: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 4,
    borderRadius: 16,
  },
  money: { fontFamily: MONEY_FONT[600] },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
  },
});
