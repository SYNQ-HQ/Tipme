import { StyleSheet, View } from 'react-native';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** A word at the end of a row that is neither good news nor bad: "Closed", "Coming". For a black card. */
export function PlainTag({ children }: { children: string }) {
  const t = useTheme();
  return (
    <View style={styles.tag}>
      <Txt kind="label" weight={700} color={t.cardInk}>
        {children}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    backgroundColor: '#ffffff1c',
  },
});
