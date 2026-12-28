import * as WebBrowser from 'expo-web-browser';
import { AppState } from 'react-native';
import { demoOn } from '~/demo/mode';

/** Android's browser is another screen, and nothing says when it is left but this app coming back. */
const backToTheApp = () =>
  new Promise<void>((resolve) => {
    let left = AppState.currentState !== 'active';
    const watch = AppState.addEventListener('change', (state) => {
      if (state !== 'active') left = true;
      else if (left) {
        watch.remove();
        resolve();
      }
    });
  });

/**
 * Opens a payment page, or our payment partner's page, over the app and waits until the person is back.
 * The website leaves for these with `location.assign` and hears `pageshow` on its return; so does this.
 * Coming back proves nothing was paid or set up: who listens asks the server again.
 */
export async function openOutside(url: string): Promise<void> {
  try {
    // The demo has no payment page, and never leaves the app.
    if (!demoOn()) {
      const { type } = await WebBrowser.openBrowserAsync(url, {
        controlsColor: '#7a32f9',
        showInRecents: true,
      });
      if (type === WebBrowser.WebBrowserResultType.OPENED) await backToTheApp();
    }
  } catch {
    // It didn't open. What was started stays open, and its screen offers to continue it.
  }
  window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  );
}
