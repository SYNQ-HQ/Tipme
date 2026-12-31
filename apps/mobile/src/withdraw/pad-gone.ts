import { Keyboard, Platform } from 'react-native';

/** Longer than a number pad takes to go. */
const PAD_OUT_MS = 400;
/** Under the phone's box the page would keep the pad's room until the box is gone. */
export const padGone = () =>
  new Promise<void>((done) => {
    if (Platform.OS !== 'android' || !Keyboard.isVisible()) return done();
    const end = () => {
      heard.remove();
      clearTimeout(late);
      done();
    };
    const heard = Keyboard.addListener('keyboardDidHide', end);
    const late = setTimeout(end, PAD_OUT_MS);
    Keyboard.dismiss();
  });
