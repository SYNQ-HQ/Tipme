import { StatusBar } from 'expo-status-bar';
import {
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Button } from '~/ui/press';
import { Txt } from '~/ui/type';
import { CodePicture } from './card';

/** The code on the whole screen, for someone to scan. A tap anywhere, or Close, ends it. */
export function FullScreen({
  model,
  card,
  open,
  onClose,
}: {
  model: QrModel;
  card: { id: string; card: string; text: string };
  open: boolean;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const small = Math.min(width, height);
  const words = (text: string, size: number) => (
    <Txt
      center
      weight={700}
      color={card.text}
      maxFontSizeMultiplier={1.2}
      style={{
        fontSize: size,
        lineHeight: size * 1.15,
        letterSpacing: -0.04 * size,
      }}
    >
      {text}
    </Txt>
  );
  return (
    <Modal
      visible={open}
      animationType={still ? 'none' : 'fade'}
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={onClose}
    >
      <StatusBar style={card.id === 'white' ? 'dark' : 'light'} />
      <Pressable
        accessible={false}
        accessibilityViewIsModal
        onPress={onClose}
        style={[styles.all, { backgroundColor: card.card }]}
      >
        {words('Scan to tip', Math.min(44, Math.max(28, small * 0.07)))}
        <CodePicture
          model={model}
          side={Math.min(width * 0.82, height * 0.62)}
        />
        {words(
          `@${model.profile.handle}`,
          Math.min(30, Math.max(20, small * 0.05)),
        )}
        <Button
          small
          label="Close"
          onPress={onClose}
          style={[
            styles.close,
            { backgroundColor: card.id === 'white' ? '#e4e0ec' : '#ffffff' },
          ]}
          kind="white"
        />
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  all: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    padding: 24,
  },
  close: { alignSelf: 'center', minWidth: 110 },
});
