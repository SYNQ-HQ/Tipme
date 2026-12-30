import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Share } from 'react-native';
import { buzz } from '~/ui/press';

export const COPY_BY_HAND =
  'We couldn’t copy it. Press and hold it to select it, then copy it.';

/** Something copied word for word, or sent on. `onCopied` only once it really is somewhere else. */
export function useCopy(text: string, onCopied?: () => void) {
  const [said, setSaid] = useState<'' | 'done' | 'by-hand'>('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    const done = await Clipboard.setStringAsync(text).catch(() => false);
    clearTimeout(timer.current);
    if (!done) return setSaid('by-hand');
    buzz.done();
    AccessibilityInfo.announceForAccessibility('Copied');
    setSaid('done');
    timer.current = setTimeout(() => setSaid(''), 2400);
    onCopied?.();
  };
  const send = () =>
    void Share.share({ message: text })
      .then((result) => {
        // Android doesn't say whether anything was done with it, so there only a copy counts.
        if (Platform.OS === 'ios' && result.action === Share.sharedAction)
          onCopied?.();
      })
      .catch(() => undefined);
  return { said, copy, send };
}
