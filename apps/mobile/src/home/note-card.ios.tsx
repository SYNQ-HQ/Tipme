import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  useReducedMotion,
} from 'react-native-reanimated';
import type { MyTipRow } from '@tipme/contracts';
import { noteWhen } from '@/lib/poster-home';
import type { Arrived } from '~/shell/arrivals';
import { Heart } from '~/ui/heart';
import { Money, Sentence, useSpoken } from '~/ui/money';
import { Press } from '~/ui/press';
import { RADIUS, useBigWords, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/**
 * What someone wrote, newest first, on lilac; pressing it opens their tip. A tip that has just come takes
 * the card, with a glad heart looking over its edge, whether or not they wrote anything.
 */
export function NoteCard({
  tip,
  arrived,
  now,
  onOpen,
}: {
  tip: MyTipRow;
  arrived: Arrived | null;
  now: number;
  onOpen: (tipId: string) => void;
}) {
  const t = useTheme();
  const under = useBigWords();
  const still = useReducedMotion();
  const spoken = useSpoken();
  const who = tip.supporterLabel ?? 'Anonymous';
  const words = tip.note?.trim() || `${who} tipped you`;
  const fresh = arrived
    ? arrived.away
      ? 'While you were away'
      : 'Just now'
    : null;
  const foot = tip.note?.trim()
    ? fresh === 'Just now'
      ? who
      : `${who}, ${noteWhen(tip.at, new Date(now))}`
    : fresh === 'Just now'
      ? 'You keep'
      : noteWhen(tip.at, new Date(now));
  return (
    <Animated.View
      key={tip.tipId}
      entering={
        fresh
          ? still
            ? FadeIn.duration(200)
            : FadeInDown.duration(300).easing(EASE_OUT)
          : undefined
      }
      style={[styles.place, fresh ? styles.peeked : null]}
    >
      <Press
        onPress={() => onOpen(tip.tipId)}
        accessibilityLabel={`${fresh ? `${fresh}. ` : ''}${spoken(words)}. ${foot}`}
        style={[styles.card, { backgroundColor: t.lilac }]}
      >
        {fresh && (
          <Txt kind="label" color={t.lilacQuiet}>
            {fresh}
          </Txt>
        )}
        <Txt
          kind="note"
          color={t.lilacInk}
          numberOfLines={4}
          style={[styles.words, fresh ? styles.beside : null]}
        >
          <Sentence text={words} />
        </Txt>
        <View style={[styles.foot, under ? styles.under : null]}>
          <Txt
            kind="small"
            color={t.lilacQuiet}
            style={under ? null : styles.who}
          >
            {foot}
          </Txt>
          <Txt kind="small" weight={600} color={t.lilacInk}>
            <Money minor={tip.netMinor} />
          </Txt>
        </View>
      </Press>
      {fresh && (
        <View style={styles.heart} pointerEvents="none">
          <Heart mood="glad" size={76} />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { marginBottom: 26 },
  peeked: { marginTop: 18 },
  card: {
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  words: { fontSize: 20, lineHeight: 26, letterSpacing: -0.4 },
  beside: { paddingRight: 80 },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 12,
  },
  under: { flexDirection: 'column', alignItems: 'flex-start' },
  who: { flex: 1 },
  heart: {
    position: 'absolute',
    right: 14,
    top: -34,
    transform: [{ rotate: '8deg' }],
  },
});
