jest.mock('~/native/config', () => ({
  API_ORIGIN: 'https://api.test',
  WEB_ORIGIN: 'https://web.test',
}));
import '~/native/boot';
import { redirectSystemPath } from '~/app/+native-intent';
import { WEB_ORIGIN } from '~/native/config';

const from = (path: string) => redirectSystemPath({ path, initial: false });

afterEach(() => void (location.hash = ''));

test.each([
  ['/dashboard/work', '#join=ABCDEFGHIJKLMNOP'],
  ['/sign-up/claim', '#claim=ABCDEFGHIJKLMNOP'],
])('a link to %s keeps its code out of the address', (path, code) => {
  expect(from(`${WEB_ORIGIN}${path}${code}`)).toBe(path);
  expect(location.hash).toBe(code);
});
test('a second link while the app is open tells the screen its code changed', () => {
  const told = jest.fn();
  window.addEventListener('hashchange', told);
  from(`${WEB_ORIGIN}/sign-up/claim#claim=ABCDEFGHIJKLMNOP`);
  window.removeEventListener('hashchange', told);
  expect(told).toHaveBeenCalledTimes(1);
});
test('a link to a public page opens Home, and any other part is not kept', () => {
  expect(from(`${WEB_ORIGIN}/@adaeze`)).toBe('/');
  from(`${WEB_ORIGIN}/dashboard/tips#top`);
  expect(location.hash).toBe('');
});
