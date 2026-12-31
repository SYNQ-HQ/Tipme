import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import type { MyStudio, StudioIssue } from '@tipme/contracts';
import { useStudioEditor } from '@/app/dashboard/studio/use-studio-editor';
import type { Part } from '@/lib/redesign-studio';
import { useReturn } from '~/withdraw/parts';
import { lendAddress, takeAddressBack } from './lent-address';
import { useCoverPick } from './use-cover-pick';

export type Opened = {
  template: string | null;
  /** From Home's "See it": put on in the draft, as if picked here. */
  style: string | null;
  again: () => void;
};

/** The website's own editor, opened on what was read: which part is in sight, and what waits for what. */
export function useOpenedStudio(
  initial: MyStudio,
  { template, style, again }: Opened,
) {
  const router = useRouter();
  // Around the editor's own first effect, which reads the address.
  useEffect(() => {
    if (style) lendAddress('style', style);
    else if (template) lendAddress('template', template);
  }, [style, template]);
  // Cover is its own part here; the editor keeps it with the styles.
  const [cover, setCover] = useState(false);
  const editor = useStudioEditor(initial, {
    onShowCover: () => setCover(true),
  });
  useEffect(() => {
    if (!template && !style) return;
    takeAddressBack();
    router.setParams({ template: undefined, style: undefined });
  }, [template, style, router]);

  const { studio, readOnly, canDiscard } = editor;
  const pick = useCoverPick(editor);
  useReturn(() => {
    // Something here isn't saved: keep it on the screen rather than read over it.
    if (studio.save === 'saved' && !studio.coverBusy && !pick.resting) again();
  });

  const part: Part =
    editor.tab === 'style' ? (cover ? 'cover' : 'look') : editor.tab;
  const show = (next: Part) => {
    setCover(next === 'cover');
    editor.setTab(next === 'look' || next === 'cover' ? 'style' : next);
  };
  /** A fix that needs the person: the styles, or a block's form. */
  const input = (issue: StudioIssue, fixId: string) => {
    if (fixId === 'choose-free-style') show('look');
    else {
      setCover(false);
      editor.input(issue, fixId);
    }
  };
  return {
    editor,
    pick,
    part,
    show,
    input,
    discardOff: editor.bar.discardOff || pick.resting,
    // Nothing new to put on the page: Publish waits, as Discard does.
    publishOff: readOnly || studio.coverBusy || pick.resting || !canDiscard,
  };
}
export type OpenedStudio = ReturnType<typeof useOpenedStudio>;
