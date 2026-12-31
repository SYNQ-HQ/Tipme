import { useState, type ReactNode } from 'react';
import { Modal, StatusBar } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import {
  initialWindowMetrics,
  SafeAreaProvider,
} from 'react-native-safe-area-context';
import { useTheme } from '~/ui/theme';

const clockOn = (dark: boolean) =>
  StatusBar.setBarStyle(dark ? 'light-content' : 'dark-content');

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
}) => {
  const { dark } = useTheme();
  // Told before its window is made, too. What colours the clock is loaded at its first use, and only knows the windows
  // opened after that: as TipMe starts this one would come before it, and keep the launch screen's white clock.
  useState(() => clockOn(dark));
  return (
    <Modal
      visible
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={onBack}
      onShow={() => {
        clockOn(dark);
        onShown?.();
      }}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={initialWindowMetrics ?? undefined}>
          <KeyboardProvider>{children}</KeyboardProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
};
