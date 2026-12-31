import { requireOptionalNativeModule } from 'expo';
import { isTestCopy } from './test-copy';

/** Android's alone (modules/picture-cookies): an iPhone's pictures carry its cookies already. */
const own = requireOptionalNativeModule<{ share: () => void }>(
  'PictureCookies',
);

/**
 * The test copy answers nothing without its own password's cookie, pictures included. Android asks for pictures
 * without any, so there a photo or logo never came and its letter stood in. Before the first picture.
 */
export function letPicturesIn(api: string): void {
  if (isTestCopy(api)) own?.share();
}
