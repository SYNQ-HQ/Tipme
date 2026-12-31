import { useState } from 'react';
import { Platform, Share } from 'react-native';
import { useRecipient } from '@/components/account/recipient-context';
import { WEB_ORIGIN } from '~/native/config';

/** "Share link": the phone's own share sheet, with the person's page. */
export function useShareLink(): { share: () => Promise<void>; shared: string } {
  const { profile } = useRecipient();
  const [shared] = useState('');
  const first = profile.displayName.split(/\s+/)[0] ?? profile.displayName;
  const share = async () => {
    const url = `${WEB_ORIGIN}/@${profile.handle}`;
    const title = `Tip ${first} on TipMe`;
    // iOS sends a link as a link; Android only takes words.
    await Share.share(
      Platform.OS === 'ios' ? { title, url } : { title, message: url },
    ).catch(() => undefined);
  };
  return { share, shared };
}
