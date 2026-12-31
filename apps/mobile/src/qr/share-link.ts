import { Platform, Share } from 'react-native';

/** The phone's share sheet with a link: iOS sends it as a link, Android only takes words. */
export async function shareLink(url: string): Promise<void> {
  await Share.share(Platform.OS === 'ios' ? { url } : { message: url }).catch(
    () => undefined,
  );
}
