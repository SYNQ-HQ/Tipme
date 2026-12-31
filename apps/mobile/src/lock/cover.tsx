import { useEffect, useState, type ReactNode } from 'react';
import { Modal, StatusBar } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  initialWindowMetrics,
  SafeAreaProvider,
} from 'react-native-safe-area-context';
import { appPin } from '~/native/app-pin';
import { useTheme } from '~/ui/theme';

/**
 * Over everything TipMe has open, its sheets too. `onBack`: the phone's own way back. The app's KeyboardProvider
 * follows the pad in here as well: one of its own would silence that one for good, once this closes.
 */
export const Cover = ({
  onBack,
  onShown,
  white = false,
  children,
}: {
  onBack: () => void;
  /** It has its own window now, which can take the number pad. */
  onShown?: () => void;
  /** The page on it is white, whatever the look. */
  white?: boolean;
  children: ReactNode;
}) => {
  const { dark } = useTheme();
  const ink = white || !dark;
  // Its window copies the clock of the one under it as it opens. That one is told first, and may not have heard yet:
  // so once it is there, it is told itself. The keyboard library only ever colours the one under it.
  useState(() => StatusBar.setBarStyle(ink ? 'dark-content' : 'light-content'));
  const [there, setThere] = useState(false);
  useEffect(() => {
    if (there) void appPin.clock(ink);
  }, [there, ink]);
  return (
    <Modal
      visible
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={onBack}
      onShow={() => {
        setThere(true);
        onShown?.();
      }}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={initialWindowMetrics ?? undefined}>
          {children}
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
};
