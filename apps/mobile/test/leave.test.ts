import * as WebBrowser from 'expo-web-browser';
import '~/native/boot';
import { setDemo } from '~/demo/mode';

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(async () => ({ type: 'cancel' })),
  WebBrowserResultType: { OPENED: 'opened' },
}));

const back = () =>
  new Promise<void>((resolve) =>
    window.addEventListener('pageshow', () => resolve(), { once: true }),
  );

test('leaving for a payment page opens it over the app, and closing it is coming back', async () => {
  const returned = back();
  location.assign('https://pay.test/abc');
  await returned;
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(
    'https://pay.test/abc',
    expect.anything(),
  );
});
test('the demo never opens a payment page', async () => {
  setDemo(true);
  jest.mocked(WebBrowser.openBrowserAsync).mockClear();
  const returned = back();
  location.assign('https://pay.test/abc');
  await returned;
  expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
});
