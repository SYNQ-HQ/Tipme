import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { IconButton, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { HandOverProps } from './hand-over-props';

export const FULL_ICON = undefined;

export const shareInBar = ({ off, send }: HandOverProps): ReactNode => (
  <IconButton
    plain
    icon="share"
    label="Share your code"
    onPress={off ? undefined : () => void send(false)}
  />
);

/** The address the code opens: pressed, it is copied. */
export function CodeLink({ link, copy }: HandOverProps) {
  const t = useTheme();
  return (
    <View style={styles.link}>
      <TextButton
        label={
          <Txt kind="small" color={t.cardQuiet}>
            {link}
          </Txt>
        }
        accessibilityLabel={`Copy link, ${link}`}
        onPress={() => void copy()}
      />
    </View>
  );
}

/** Android's three buttons. An iPhone's share sheet has them all. */
export const HandOver = (_: HandOverProps) => null;

const styles = StyleSheet.create({ link: { alignSelf: 'center' } });
