import { Platform, Share } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { WEB_ORIGIN } from '~/native/config';

/** The phone's own share sheet, with a link and the words sent before it. */
export async function shareLink(url: string, words?: string): Promise<void> {
  // iOS sends a link as a link; Android only takes words.
  await Share.share(
    Platform.OS === 'ios'
      ? { url, ...(words ? { message: words } : {}) }
      : { message: words ? `${words} ${url}` : url },
  ).catch(() => undefined);
}
export const sharePage = ({ links }: GivingOrganisationDetail) =>
  shareLink(`${WEB_ORIGIN}${links.page}`);
