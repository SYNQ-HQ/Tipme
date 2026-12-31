import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { MyProfile } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { apiFetch } from '@/lib/session-client';
import { freeChangeWords, takeBackBannerWords } from '@/lib/take-back-words';
import { Notice } from '~/ui/parts';

/**
 * TipMe is taking a username back, or has given the page a new one it can change once for free. Seeing
 * the first can start its notice clock, so it is only reported while it is really on the screen (it is
 * the first thing on Home, and the app is in front).
 */
export function TakeBackNotice() {
  const { profile, setProfile } = useRecipient();
  const takeBack = profile.usernameTakeBack ?? null;
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!takeBack) return;
    const report = () => {
      if (
        reported.current === takeBack.id ||
        AppState.currentState !== 'active'
      )
        return;
      reported.current = takeBack.id;
      void apiFetch<MyProfile>(
        `/v1/me/handle/take-back/${encodeURIComponent(takeBack.id)}/seen`,
        {
          method: 'POST',
        },
      ).then((result) => {
        if (result.ok) setProfile(result.data);
        else reported.current = null;
      });
    };
    report();
    const sub = AppState.addEventListener('change', report);
    return () => sub.remove();
  }, [takeBack, setProfile]);

  if (takeBack) {
    const words = takeBackBannerWords(takeBack);
    return (
      <Notice
        title={words.title}
        body={words.why}
        {...(words.action
          ? {
              action: {
                label: words.action,
                href: '/dashboard/settings#handle',
              },
            }
          : {})}
      />
    );
  }
  const free = profile.usernameFreeChange;
  if (!free) return null;
  const after = freeChangeWords(free);
  return (
    <Notice
      title={after.title}
      action={{ label: after.action, href: '/dashboard/settings#handle' }}
    />
  );
}
