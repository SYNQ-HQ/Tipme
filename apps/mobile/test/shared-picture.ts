import * as Sharing from 'expo-sharing';
import { Platform, type Share } from 'react-native';

/**
 * The pictures handed to other apps: an iPhone gives the link with one, Android's own way to hand a file over has
 * no place for words.
 */
export function sharedPictures(
  share: jest.SpyInstance<unknown, Parameters<typeof Share.share>>,
): { file?: string; link?: string }[] {
  if (Platform.OS === 'android')
    return jest
      .mocked(Sharing.shareAsync)
      .mock.calls.map(([file]) => ({ file }));
  return share.mock.calls.map(([what]) => ({
    file: 'url' in what ? what.url : undefined,
    link: what.message,
  }));
}
/** Whether a link went with it, where one can. */
export const linkOf = (link: unknown) =>
  Platform.OS === 'android' ? {} : { link };
