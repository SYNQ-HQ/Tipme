import { StatusBar } from 'expo-status-bar';
import {
  Modal,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import type { ReactNode } from 'react';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Press } from '~/ui/press';
import { Icon } from '~/ui/icon';
import { FONT, Txt } from '~/ui/type';
import { CodePicture } from './square';

const ANDROID = Platform.OS === 'android';

/** How large the code can be. */
export function useCodeSide(): number {
  const { width, height } = useWindowDimensions();
  return Math.min(width - 48, height * 0.6);
}

/** The code alone on white, for someone to scan: white in the dark look too, so every phone reads it. */
export function FullScreen({
  model,
  open,
  onClose,
}: {
  model: QrModel;
  card?: unknown;
  open: boolean;
  onClose: () => void;
}) {
  const side = useCodeSide();
  const still = useReducedMotion();
  return (
    <Modal
      visible={open}
      animationType={still ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <WhitePage handle={model.profile.handle} onClose={onClose}>
        <CodePicture model={model} side={side} />
      </WhitePage>
    </Modal>
  );
}

export function WhitePage({
  handle,
  onClose,
  children,
}: {
  handle: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const top = initialWindowMetrics?.insets.top ?? 20;
  const words = (text: string, size: number) => (
    <Txt
      center
      color="#0b0b0b"
      maxFontSizeMultiplier={1.2}
      style={{
        fontFamily: FONT[ANDROID ? 600 : 700],
        fontWeight: undefined,
        fontSize: size,
        lineHeight: size * 1.25,
        letterSpacing: ANDROID ? 0 : size * -0.03,
      }}
    >
      {text}
    </Txt>
  );
  return (
    <>
      <StatusBar style="dark" />
      <View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={styles.all}
      >
        {words('Scan to tip', 28)}
        {children}
        {/* A long username is smaller, and never cut. */}
        {words(
          `@${handle}`,
          Math.min(20, (width - 48) / ((handle.length + 1) * 0.6)),
        )}
        <View style={[styles.corner, { top: top + 4 }]}>
          <Press
            accessibilityLabel="Close"
            onPress={onClose}
            hitSlop={8}
            style={styles.close}
          >
            <Icon
              name="x"
              color="#000000"
              size={ANDROID ? 24 : 18}
              width={ANDROID ? 2 : 2.5}
            />
          </Press>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  all: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    backgroundColor: '#ffffff',
  },
  corner: { position: 'absolute', ...(ANDROID ? { left: 4 } : { right: 16 }) },
  close: {
    width: ANDROID ? 48 : 44,
    height: ANDROID ? 48 : 44,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ANDROID ? 'transparent' : '#7878801f',
  },
});
