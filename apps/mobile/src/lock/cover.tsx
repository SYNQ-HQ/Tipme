import type { ReactNode } from 'react';
import { Modal } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import {
  initialWindowMetrics,
  SafeAreaProvider,
} from 'react-native-safe-area-context';

/** Over everything TipMe has open, its sheets too. `onBack`: the phone's own way back. */
export const Cover = ({
  onBack,
  onShown,
  children,
}: {
  onBack: () => void;
  /** It has its own window now, which can take the number pad. */
  onShown?: () => void;
  children: ReactNode;
}) => (
  <Modal
    visible
    statusBarTranslucent
    navigationBarTranslucent
    animationType="none"
    onRequestClose={onBack}
    onShow={onShown}
  >
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics ?? undefined}>
        <KeyboardProvider>{children}</KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  </Modal>
);
