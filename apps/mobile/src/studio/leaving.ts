import { useIsFocused, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { type AlertButton } from 'react-native';
import { Ask } from '~/ui/ask';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';

/** A save this slow gets a question instead of a button that seems to do nothing. */
const SLOW_MS = 3000;

/**
 * Closing Design, by its cross or pulled down. What is on its way is waited for; then, with changes nobody sees
 * yet, the person says whether they stay for next time or go. Only a change that can't be saved can be lost,
 * and that is asked first.
 */
export function useLeaving({
  editor,
  busy,
  waiting,
  discardOff,
  changed,
  drop,
}: {
  editor: StudioEditorModel;
  /** Being published: it stays. */
  busy: boolean;
  /** Something isn't saved yet. */
  waiting: boolean;
  discardOff: boolean;
  /** A block's own page has something not kept. */
  changed: boolean;
  drop: () => void;
}): void {
  const { studio, canDiscard } = editor;
  // Under another page nobody is closing Design: a link there moves on, and what was changed stays saved.
  const inSight = useIsFocused();
  const unseen = inSight && canDiscard && !discardOff && !studio.previewing;
  /** Where they were going, while a save is waited for. */
  const [going, setGoing] = useState<(() => void) | null>(null);
  const [pass, setPass] = useState<(() => void) | null>(null);
  const [slow, setSlow] = useState(false);
  const now = useRef(editor);
  useEffect(() => {
    now.current = editor;
  });

  const askKeep = (go: () => void) =>
    Ask.alert('Keep these changes?', 'They’re saved here until you publish.', [
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () =>
          void now.current.discard().then((gone) => {
            if (gone) setPass(() => go);
            else
              Ask.alert(
                'Your changes weren’t discarded',
                'Try again in a moment.',
              );
          }),
      },
      { text: 'Keep', isPreferred: true, onPress: () => setPass(() => go) },
    ]);
  const askLose = (go: () => void) => {
    const anyway: AlertButton = {
      text: 'Leave anyway',
      style: 'destructive',
      onPress: () => setPass(() => go),
    };
    Ask.alert(
      'Your last change isn’t saved',
      studio.stale
        ? 'This design was saved somewhere else, so what you changed here can’t be saved.'
        : 'Check your connection and try again. If you leave now, it may be lost.',
      [{ text: 'Keep editing', style: 'cancel' }, anyway],
    );
  };

  usePreventRemove(
    !pass && (busy || changed || waiting || unseen),
    ({ repeat }) => {
      if (busy) return;
      if (changed) {
        askDiscard(drop);
        return;
      }
      if (!waiting) {
        askKeep(repeat);
        return;
      }
      if (studio.stale) {
        askLose(repeat);
        return;
      }
      setSlow(false);
      setGoing(() => repeat);
      studio.retry();
    },
  );
  // Once nothing holds the sheet any more.
  useEffect(() => pass?.(), [pass]);

  const failed = studio.save === 'failed';
  const answered = going !== null && !slow && (failed || !waiting);
  useEffect(() => {
    if (!answered || !going) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- put once: `going` is gone before the next draw
    setGoing(null);
    if (failed) askLose(going);
    else if (unseen) askKeep(going);
    else setPass(() => going);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the questions are made anew at each draw
  }, [answered, going, failed, unseen]);
  useEffect(() => {
    if (!going || slow) return;
    const timer = setTimeout(() => {
      setSlow(true);
      Ask.alert('Still saving', 'Your last change is on its way.', [
        {
          text: 'Leave anyway',
          style: 'destructive',
          onPress: () => setPass(() => going),
        },
        { text: 'Wait', isPreferred: true, onPress: () => setSlow(false) },
      ]);
    }, SLOW_MS);
    return () => clearTimeout(timer);
  }, [going, slow]);
}

/** Going back from something typed and not kept. */
export function askDiscard(onDiscard: () => void): void {
  Ask.alert('Discard changes?', undefined, [
    { text: 'Keep editing', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: onDiscard },
  ]);
}
