const mockShare = jest.fn();
jest.mock('expo', () => ({
  ...jest.requireActual<object>('expo'),
  requireOptionalNativeModule: (name: string) =>
    name === 'PictureCookies' ? { share: () => mockShare() } : null,
}));
import { letPicturesIn } from '~/native/picture-cookies';

// Android loads pictures over a connection of its own, without the phone's cookies. The test copy lets nothing in
// without its cookie, so there every photo and logo was refused and its letter showed instead.
beforeEach(() => mockShare.mockClear());

test('on the test copy a picture is asked for with the cookies the other calls carry', () => {
  letPicturesIn('https://api.staging.usetipme.xyz');
  expect(mockShare).toHaveBeenCalledTimes(1);
});
test('anywhere else a picture never says who is asking', () => {
  letPicturesIn('https://api.usetipme.xyz');
  letPicturesIn('https://staging.example.com.evil.test');
  letPicturesIn('http://127.0.0.1:4477');
  expect(mockShare).not.toHaveBeenCalled();
});
