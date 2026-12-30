import { StyleSheet, View } from 'react-native';
import Animated, {
  FadeInUp,
  FadeOutUp,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Press } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { CodePicture, SquareCard } from './card';

const SIDE = 104;

/**
 * The styles are under the code, so it scrolls away as they are tried. This keeps a small one at the top
 * until the big one is back; a tap goes up to it.
 */
export function PinnedCode({
  model,
  card,
  onPress,
}: {
  model: QrModel;
  card: { card: string; text: string };
  onPress: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const { design, art, finding, previewing, style } = model;
  const failed = design !== null && !art.ready && Boolean(art.error);
  const waiting = finding || (design !== null && !art.ready);
  const words = finding
    ? 'Finding that campaign'
    : failed
      ? 'That didn’t draw. See why'
      : waiting
        ? 'Drawing it'
        : previewing
          ? 'A Pro design. Preview only'
          : 'See it bigger';
  const name = design?.name ?? style.name;
  return (
    <Animated.View
      entering={still ? undefined : FadeInUp.duration(180)}
      exiting={still ? undefined : FadeOutUp.duration(140)}
      style={[
        styles.place,
        {
          top: insets.top + 8,
          left: insets.left + 10,
          right: insets.right + 10,
        },
      ]}
    >
      <View style={styles.room}>
        <Press
          give={0.99}
          accessibilityLabel={`${name}. ${words}`}
          onPress={onPress}
          style={[
            styles.pin,
            { backgroundColor: t.sheet, borderColor: t.sheetLine },
          ]}
        >
          <View
            style={styles.code}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {!waiting && (
              <SquareCard
                side={SIDE}
                card={card}
                handle={model.profile.handle}
                lettered={false}
              >
                {(side) => <CodePicture model={model} side={side} />}
              </SquareCard>
            )}
          </View>
          <View style={styles.words}>
            <Txt kind="strong" color={t.sheetInk}>
              {name}
            </Txt>
            <Txt kind="tiny" color={t.sheetQuiet}>
              {words}
            </Txt>
          </View>
        </Press>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute' },
  // As wide as the phone allows: a button takes no width of its own, so its parent gives it one.
  room: { width: '100%', maxWidth: 460, alignSelf: 'center' },
  pin: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 8,
    borderRadius: 24,
    borderWidth: 1,
    boxShadow: '0 10px 30px #0b0b0b38',
  },
  code: {
    width: SIDE,
    height: SIDE,
    overflow: 'hidden',
    borderRadius: 16,
    backgroundColor: '#88888822',
  },
  words: { flex: 1, minWidth: 0 },
});
