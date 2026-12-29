import { useEffect, useRef, useState } from 'react';
import type { StudioCoverType } from '@tipme/contracts';
import {
  coverHasPhoto,
  withCover,
} from '@/app/dashboard/studio/style-tab-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import {
  choiceBody,
  draftFromChoice,
  type CoverDraft,
} from '@/lib/cover-choice';
import { coverKey } from '@/lib/redesign-studio';
import { say } from '~/ui/toast';

/** One of the moving covers, as this plan can have it: Free plays each once, in its own colours. */
export const movingCover = (
  id: string,
  chosen: CoverDraft,
  pro: boolean,
): CoverDraft => ({
  design: null,
  colour: chosen.colour,
  animation: id,
  motion: pro ? (chosen.motion ?? 'once') : 'once',
  animationColour: pro ? (chosen.animationColour ?? null) : null,
});

/** A few quick changes (a cover, then its colour) are saved once they rest. */
const SETTLE_MS = 450;

/**
 * One of TipMe's own covers, waiting for Publish with the rest of the design: the website's own steps
 * (studio-cover.tsx, whose file draws a web page). Kept by the screen, not the Cover part, so looking at
 * another part never drops a choice.
 */
export function useCoverPick(editor: StudioEditorModel) {
  const { profile, plan, draft, studio, setCoverPickerBusy } = editor;
  const pro = plan === 'pro';
  const held = studio.draftCover;
  const photo = coverHasPhoto(held, Boolean(profile.coverChoice?.hasPhoto));
  const [picking, setPicking] = useState<CoverDraft | null>(null);
  const waiting = useRef<CoverDraft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const save = async () => {
    const chosen = waiting.current;
    if (!chosen) return;
    waiting.current = null;
    const result = await studio.cover.choose(choiceBody(chosen, pro));
    // Another was chosen meanwhile: its own save says how it went.
    if (waiting.current) return;
    if (result === null) {
      // A photo, or the choice before this one, is still on its way: after it.
      waiting.current = chosen;
      timer.current = setTimeout(() => void latest.current(), SETTLE_MS);
      return;
    }
    setPicking(null);
    setCoverPickerBusy(false);
    if (!result.ok)
      say(
        result.code === 'COVER_DESIGN_PRO_REQUIRED'
          ? 'That cover comes with Pro.'
          : 'We couldn’t save that cover. Please try again.',
      );
  };
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  // Leaving the screen saves a choice still resting.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      void latest.current();
    },
    [],
  );

  const setType = (cover: StudioCoverType) => {
    editor.setCoverChoice(cover);
    if (draft.cover !== cover)
      studio.update((doc) =>
        doc.cover === cover ? doc : withCover(doc, cover),
      );
  };
  const chosen =
    picking ??
    draftFromChoice(
      held?.action === 'design' ? held.choice : profile.coverChoice,
      pro,
    );
  return {
    chosen,
    /** Chosen and not saved yet: Publish and Discard wait for it. */
    resting: picking !== null,
    /** The chosen tile. While one is on its way it already looks chosen. */
    key: coverKey(draft.cover, chosen, photo && !picking),
    photo,
    choose(next: CoverDraft) {
      setType('yours');
      waiting.current = next;
      setPicking(next);
      setCoverPickerBusy(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void latest.current(), SETTLE_MS);
    },
    setType,
  };
}
export type CoverPick = ReturnType<typeof useCoverPick>;
