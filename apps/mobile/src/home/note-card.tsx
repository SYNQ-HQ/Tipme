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
import { Money, Sentence, useSpoken } from '~/ui/money';
import { Press } from '~/ui/press';
import { RADIUS, useBigWords, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const ENTERS = Easing.bezier(0.05, 0.7, 0.1, 1);

/**
 * What someone wrote, newest first, on lilac; pressing it opens their tip. A tip that has just come takes the
 * card once its moment (moment.tsx) is over, whether or not they wrote anything.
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
  const note = tip.note?.trim();
  const words = note || `${who} tipped you`;
  const when = arrived
    ? arrived.away
      ? 'while you were away'
      : 'just now'
    : noteWhen(tip.at, new Date(now));
  const foot = note
    ? `${who}, ${when}`
    : when.charAt(0).toUpperCase() + when.slice(1);
  return (
    <Animated.View
      key={tip.tipId}
      entering={
        arrived
          ? still
            ? FadeIn.duration(200)
            : FadeInDown.duration(300).easing(ENTERS)
          : undefined
      }
      style={styles.place}
    >
      <Press
        onPress={() => onOpen(tip.tipId)}
        accessibilityLabel={`${spoken(words)}. ${foot}`}
        ripple={t.lilacInk}
        style={[styles.card, { backgroundColor: t.lilac }]}
      >
        <Txt kind="note" color={t.lilacInk} numberOfLines={4}>
          <Sentence text={words} />
        </Txt>
        <View style={[styles.foot, under ? styles.under : null]}>
          <Txt
            kind="label"
            color={t.lilacInk}
            style={under ? null : styles.who}
          >
            {foot}
          </Txt>
          <Txt kind="label" color={t.lilacInk}>
            <Money minor={tip.netMinor} />
          </Txt>
        </View>
      </Press>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { marginBottom: 24 },
  card: { padding: 16, borderRadius: RADIUS.card },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 12,
  },
  under: { flexDirection: 'column', alignItems: 'flex-start' },
  who: { flex: 1 },
});
