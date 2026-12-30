import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';

/** Leaving the app itself saves at once: the phone may close it at any time after this. */
export function useSavedWhenAway({
  save,
  stale,
  retry,
}: StudioEditorModel['studio']): void {
  const now = useRef({ save, stale, retry });
  useEffect(() => {
    now.current = { save, stale, retry };
  });
  useEffect(() => {
    const listening = AppState.addEventListener('change', (state) => {
      const { save, stale, retry } = now.current;
      if (state !== 'active' && save !== 'saved' && !stale) retry();
    });
    return () => listening.remove();
  }, []);
}
