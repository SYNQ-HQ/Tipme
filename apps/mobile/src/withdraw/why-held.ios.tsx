import { StyleSheet, View } from 'react-native';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** Why a tip or a withdrawal can wait: in Help, and behind the money that is waiting. */
export function WhyHeldWords() {
  const t = useTheme();
  return (
    <View style={styles.words}>
      <Txt color={t.ink}>
        A new tip can wait a short while before you withdraw it, in case the
        person who paid says it wasn’t them.
      </Txt>
      <Txt color={t.ink}>
        If something needs a second look, or we need to confirm who you are, a
        withdrawal can wait too. Your money stays safe in your balance.
      </Txt>
    </View>
  );
}
const styles = StyleSheet.create({
  words: { gap: 14, marginHorizontal: 16, marginBottom: 20 },
});
