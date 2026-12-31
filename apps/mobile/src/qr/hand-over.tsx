import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { Acts } from '~/ui/acts';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { HandOverProps } from './hand-over-props';

/** On the button that fills the screen with the code. */
export const FULL_ICON = 'bright' as const;

/** Android has these in sight, under the code. */
export const shareInBar = (_: HandOverProps): ReactNode => undefined;

/** The address the code opens, to read: copying it is one of the three below. */
export function CodeLink({ link }: HandOverProps) {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.cardQuiet} center style={styles.link}>
      {link}
    </Txt>
  );
}

/** The code's picture given to another app or kept, and its link copied. */
export const HandOver = ({ link, off, send, copy }: HandOverProps) => (
  <Acts
    items={[
      {
        words: 'Share',
        label: 'Share your code',
        icon: 'share',
        disabled: off,
        onPress: () => void send(false),
      },
      {
        words: 'Save',
        label: 'Save your code',
        icon: 'down',
        disabled: off,
        onPress: () => void send(true),
      },
      {
        words: 'Copy',
        label: `Copy link, ${link}`,
        icon: 'copy',
        onPress: () => void copy(),
      },
    ]}
  />
);

const styles = StyleSheet.create({ link: { marginVertical: 12 } });
