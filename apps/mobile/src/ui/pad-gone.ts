import { Platform } from 'react-native';
import { KeyboardController } from 'react-native-keyboard-controller';

/** Longer than a number pad takes to go. */
const PAD_OUT_MS = 400;
/** React Native's own Keyboard never hears of a pad in a window over the page. */
const padUp = () => Platform.OS === 'android' && KeyboardController.isVisible();

/** Under the phone's box the page would keep the pad's room until the box is gone. */
export const padGone = async (): Promise<void> => {
  if (!padUp()) return;
  let late: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    KeyboardController.dismiss(),
    new Promise<void>((done) => (late = setTimeout(done, PAD_OUT_MS))),
  ]);
  clearTimeout(late);
};

/**
 * Before a window over the page closes, on Android: one that goes with its pad up tells the page that the pad is
 * there, and nothing takes that back. The page's button would stay in the middle of the screen.
 */
export const afterPad = (then: () => void): void => {
  if (padUp()) void padGone().then(then);
  else then();
};
