import type { ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import {
  initialWindowMetrics,
  SafeAreaProvider,
} from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';

/** Over everything TipMe has open: a view of the window's own, where a sheet would be under the next one. */
export const Cover = ({
  children,
}: {
  onBack: () => void;
  onShown?: () => void;
  white?: boolean;
  children: ReactNode;
}) => (
  <FullWindowOverlay unstable_accessibilityContainerViewIsModal>
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics ?? undefined}>
        <KeyboardProvider>{children}</KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  </FullWindowOverlay>
);
