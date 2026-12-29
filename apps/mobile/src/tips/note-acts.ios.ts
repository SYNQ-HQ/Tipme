import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import type { MenuItem } from '~/ui/menu';
import { buzz } from '~/ui/press';
import { say } from '~/ui/toast';

const lists = new Set<(tipId: string) => void>();
/** A note hidden or reported anywhere leaves every list at once, even if the reads after it fail. */
export function useNoteGone(leave: (tipId: string) => void): void {
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  useEffect(() => {
    const tell = (tipId: string) => latest.current(tipId);
    lists.add(tell);
    return () => void lists.delete(tell);
  }, []);
}

/** Sends it, and says so if it wasn't done. True when it was. */
export async function noteAct(
  tipId: string,
  action: 'hide' | 'report',
  body: object,
): Promise<boolean> {
  const result = await apiFetch(
    `/v1/me/tips/${encodeURIComponent(tipId)}/message/${action}`,
    { method: 'POST', body },
  );
  if (result.ok) {
    buzz.done();
    lists.forEach((tell) => tell(tipId));
  } else say('That didn’t work. Try again.');
  return result.ok;
}

const askToHide = (tipId: string) =>
  Alert.alert(
    'Hide this note?',
    'It disappears from your dashboard. You can’t bring it back yet.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Hide note',
        style: 'destructive',
        onPress: () => void noteAct(tipId, 'hide', {}),
      },
    ],
  );

/** What can be done with a note: one list for the row held down, the swipe and the tip's own page. */
export function useNoteActs() {
  const router = useRouter();
  return {
    hide: askToHide,
    menu: (tipId: string, note: string): [MenuItem[], MenuItem[]] => [
      [
        {
          label: 'Copy note',
          icon: 'copy',
          onPress: () =>
            void Clipboard.setStringAsync(note).then(
              () => say('Copied'),
              () => say('We couldn’t copy it. Please try again.'),
            ),
        },
        {
          label: 'Hide note',
          icon: 'eyeOff',
          onPress: () => askToHide(tipId),
        },
      ],
      [
        {
          label: 'Report note',
          icon: 'flag',
          bad: true,
          onPress: () =>
            router.push(
              `/dashboard/report-note?tipId=${encodeURIComponent(tipId)}` as never,
            ),
        },
      ],
    ],
  };
}
