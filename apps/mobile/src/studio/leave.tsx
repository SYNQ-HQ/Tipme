import { usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { Acts } from '~/settings/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { Hint } from './bits';

/** A save this slow gets the question instead of a button that seems to do nothing. */
const SLOW_MS = 3000;

/**
 * No change is lost by leaving. Going back waits for the save and then goes; only when it can't be saved
 * is the person asked, as a browser asks before it closes the website's editor.
 */
export function Leave({ studio }: { studio: StudioEditorModel['studio'] }) {
  const { save, retry, stale } = studio;
  const kept = save === 'saved';
  /** They want to go, and a save is on its way. */
  const [going, setGoing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pass, setPass] = useState(false);
  /** Where they were going, until they get there or choose to stay. */
  const go = useRef<(() => void) | null>(null);

  usePreventRemove(!kept && !pass, ({ repeat }) => {
    go.current = repeat;
    if (stale) {
      setAsking(true);
      return;
    }
    setGoing(true);
    retry();
  });
  if (going && save === 'failed') {
    setGoing(false);
    setAsking(true);
  }
  if (going && kept) {
    setGoing(false);
    setAsking(false);
  }
  useEffect(() => {
    if (!kept) return;
    const leave = go.current;
    go.current = null;
    leave?.();
  }, [kept]);
  useEffect(() => {
    if (!going) return;
    const slow = setTimeout(() => setAsking(true), SLOW_MS);
    return () => clearTimeout(slow);
  }, [going]);

  // Leaving the app itself: the phone may close it at any time after this.
  const now = useRef({ kept, stale, retry });
  useEffect(() => {
    now.current = { kept, stale, retry };
  });
  useEffect(() => {
    const listening = AppState.addEventListener('change', (state) => {
      const { kept, stale, retry } = now.current;
      if (state !== 'active' && !kept && !stale) retry();
    });
    return () => listening.remove();
  }, []);

  const stay = () => {
    go.current = null;
    setGoing(false);
    setAsking(false);
  };
  return (
    <Sheet
      open={asking}
      title={going ? 'Still saving' : 'Your last change isn’t saved'}
      onClose={stay}
      testID="studio-leave"
    >
      <Hint>
        {going
          ? 'Your last change is on its way. We’ll take you back as soon as it’s saved.'
          : stale
            ? 'This design was saved somewhere else, so what you changed here can’t be saved. If you leave, it goes.'
            : 'We couldn’t save it. Check your connection and try again. If you leave now, it may be lost.'}
      </Hint>
      <Acts>
        {!going && !stale && (
          <Button
            full
            label="Try again"
            onPress={() => {
              setGoing(true);
              setAsking(false);
              retry();
            }}
          />
        )}
        <Button
          full
          kind={stale || going ? 'black' : 'quiet'}
          label="Keep editing"
          onPress={stay}
        />
        <Button
          full
          kind="quiet"
          label="Leave anyway"
          onPress={() => {
            setPass(true);
            setAsking(false);
            go.current?.();
          }}
        />
      </Acts>
    </Sheet>
  );
}
