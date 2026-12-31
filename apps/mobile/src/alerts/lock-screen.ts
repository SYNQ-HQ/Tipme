import { Platform } from 'react-native';

/** A name of Apple's; on Android it is two words like any other. */
export const LOCK_SCREEN =
  Platform.OS === 'ios' ? 'Lock Screen' : 'lock screen';
