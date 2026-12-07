// Reaching the Style tab's cover picker from elsewhere in the editor (spec
// 2026-12-07-studio-cover-upload §4.4): the Check's "Show me" and a file chosen on the preview's
// cover. Plain TypeScript, so its unit test runs in Node (test/studio-preview-cover.test.mjs).
import type { StudioDocument } from '@tipme/contracts';
import type {
  CoverShape,
  ImagePickerHandle,
} from '@/components/image-picker/image-picker';
import { withCover } from './style-tab-model.ts';

/** What the editor hands these: its state, its setters, and react-dom's `flushSync`. */
export interface CoverPickerReach {
  readOnly: boolean;
  draft: StudioDocument;
  /** react-dom's `flushSync`: the picker is mounted when it returns. */
  flush(update: () => void): void;
  /** Shows the Style tab. */
  showStyle(): void;
  /** Selects Your cover: the editor's cover choice and the draft (`withCover`). */
  chooseYours(next: StudioDocument): void;
  /** The picker's handle, once mounted (the editor's `coverPickerRef`). */
  picker(): ImagePickerHandle | null;
}

/**
 * The Style tab with Your cover selected, rendered now (`flush`), so the picker is on the page
 * before this returns; null read-only, or if it still isn't there.
 */
function reachPicker(reach: CoverPickerReach): ImagePickerHandle | null {
  if (reach.readOnly) return null;
  reach.flush(() => {
    reach.showStyle();
    if (reach.draft.cover !== 'yours')
      reach.chooseYours(withCover(reach.draft, 'yours'));
  });
  return reach.picker();
}

/**
 * "Show me": opens the picker's file chooser in the same task as the press. A browser opens a
 * chooser only inside the person's own press (iPhone Safari counts nothing later), so nothing
 * here waits for a render.
 */
export function openCoverPicker(
  reach: CoverPickerReach,
  shape: CoverShape = 'wide',
): void {
  reachPicker(reach)?.choose(shape);
}

/**
 * A file chosen on the preview's cover: the picker takes it as if chosen there (its checks, the
 * framing step, then a draft). Trusted only as far as being a File; the picker checks the rest.
 */
export function takeCoverFile(reach: CoverPickerReach, file: unknown): void {
  if (typeof File === 'undefined' || !(file instanceof File)) return;
  reachPicker(reach)?.open(file);
}

/**
 * Whether the preview offers its cover file input: only while the picker could take the file.
 * Not read-only, not behind one of the editor's modal dialogs (the page is inert then), and not
 * while the picker is positioning or saving a photo (`open` would drop the file).
 */
export const coverFromPreview = (state: {
  readOnly: boolean;
  dialogOpen: boolean;
  pickerBusy: boolean;
}): boolean => !state.readOnly && !state.dialogOpen && !state.pickerBusy;
