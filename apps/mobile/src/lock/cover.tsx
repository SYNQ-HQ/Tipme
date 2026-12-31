import { useState, type ReactNode } from 'react';
import { Modal, StatusBar } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  initialWindowMetrics,
  SafeAreaProvider,
} from 'react-native-safe-area-context';
import { useTheme } from '~/ui/theme';

/**
 * Over everything TipMe has open, its sheets too. `onBack`: the phone's own way back. The app's KeyboardProvider
 * follows the pad in here as well: one of its own would silence that one for good, once this closes.
 */
export const Cover = ({
  onBack,
  onShown,
  children,
}: {
  onBack: () => void;
  /** It has its own window now, which can take the number pad. */
  onShown?: () => void;
  children: ReactNode;
}) => {
  const { dark } = useTheme();
  // Its window copies the clock of the one under it as it opens, and nothing can change it after: the keyboard library
  // took the phone's own way over, and only ever colours that one.
  useState(() =>
    StatusBar.setBarStyle(dark ? 'light-content' : 'dark-content'),
  );
  return (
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
          {children}
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
};
