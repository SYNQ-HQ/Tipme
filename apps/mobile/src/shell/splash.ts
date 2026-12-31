import * as SplashScreen from 'expo-splash-screen';

/** Pages that draw its heart again, and haven't yet: the first is replaced by the next while they load. */
const drawing = new Set<object>();
/** As long as the picture waits for one of them. */
const AT_MOST = 1500;

/** Once it is gone this does nothing. */
const hide = () => void SplashScreen.hideAsync();

/** The app has its letters, and may be seen: at once, or when the same heart is under the picture. */
export function lettersReady(): void {
  if (drawing.size > 0) setTimeout(hide, AT_MOST);
  else hide();
}

/** Called as such a page goes up; gives what to call when it goes. */
export function heartComing(): () => void {
  const page = {};
  drawing.add(page);
  return () => {
    if (drawing.delete(page) && drawing.size === 0) hide();
  };
}
export function heartDrawn(): void {
  drawing.clear();
  hide();
}
