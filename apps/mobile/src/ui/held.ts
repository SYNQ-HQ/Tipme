import { createContext } from 'react';
import type { GestureResponderEvent } from 'react-native';

/** Around a row with a menu of its own (hold.tsx): what holding the row does. */
export const HeldContext = createContext<{
  onLongPress: (event: GestureResponderEvent) => void;
} | null>(null);

/** Around a row that opens a menu (pull.tsx): the whole of it is one button already. */
export const PulledContext = createContext(false);
