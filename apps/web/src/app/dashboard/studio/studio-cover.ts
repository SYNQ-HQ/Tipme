// The cover photo chosen in Page Studio (spec 2026-12-07-studio-cover-upload §4.2–4.4): its three
// writes, and what the editor takes from each answer. Plain TypeScript with relative imports, so
// its unit test runs in Node (test/studio-cover-picker.test.mjs).
import type { MyStudio, StudioCheckResult } from '@tipme/contracts';
import type { PickerFraming } from '@/components/image-picker/image-picker';
import { sendCover } from '../../../lib/cover-upload.ts';
import type { PickerOutcome } from '../../../lib/photo-errors.ts';
import { apiFetch } from '../../../lib/session-client.ts';

/**
 * What the editor takes from a cover answer, or from reading the Studio again after the live
 * cover changed: the server's facts (`context`, so the check's `coverKind` is the cover Publish
 * would show), the cover's framing, the draft cover and when the live one last changed, and the
 * server's check of the draft it holds (keyed by that draft, as after a save). Never the revision
 * or the published version: a cover write moves neither, and a newer revision from another tab's
 * save must still make this tab's next save stale.
 */
export interface CoverFacts {
  context: MyStudio['context'];
  coverFraming: MyStudio['coverFraming'];
  draftCover: MyStudio['draftCover'];
  liveCoverChangedAt: MyStudio['liveCoverChangedAt'];
  plan: MyStudio['plan'];
  photoAccent: MyStudio['photoAccent'];
  images: MyStudio['images'];
  server: { doc: string; check: StudioCheckResult };
}

export function coverFacts(studio: MyStudio): CoverFacts {
  return {
    context: studio.context,
    coverFraming: studio.coverFraming,
    draftCover: studio.draftCover,
    liveCoverChangedAt: studio.liveCoverChangedAt,
    plan: studio.plan,
    photoAccent: studio.photoAccent,
    images: studio.images,
    server: { doc: JSON.stringify(studio.draft), check: studio.check },
  };
}

/**
 * The picker's save: `PUT /v1/me/studio/cover`, as Settings sends its cover (the shrink, the
 * framed query, the overlap guard). The answer is the whole Studio, the new draft cover in it.
 */
export async function uploadStudioCover(
  picture: Blob,
  framing?: PickerFraming,
): Promise<
  { ok: true; studio: MyStudio } | { ok: false; outcome: PickerOutcome }
> {
  const sent = await sendCover<MyStudio>(
    '/v1/me/studio/cover',
    picture,
    framing,
  );
  return sent.ok ? { ok: true, studio: sent.data } : sent;
}

/** "Remove photo": the live photo's removal becomes the draft (none, with no live photo). */
export async function removeDraftCover(): Promise<MyStudio | null> {
  const result = await apiFetch<MyStudio>('/v1/me/studio/cover/remove', {
    method: 'POST',
  });
  return result.ok ? result.data : null;
}

/** "Keep my live cover": the draft cover is forgotten, and Publish leaves the live one. */
export async function keepLiveCover(): Promise<MyStudio | null> {
  const result = await apiFetch<MyStudio>('/v1/me/studio/cover', {
    method: 'DELETE',
  });
  return result.ok ? result.data : null;
}

/**
 * The cover picker's writes (upload, Remove photo, Keep my live cover), one at a time: while one
 * is on its way, another is refused (`refused`), so two answers can't arrive out of order and
 * leave the editor showing the older one. `setBusy` disables the buttons meanwhile.
 */
export function oneAtATime(setBusy: (busy: boolean) => void) {
  let running = false;
  return async <T>(write: () => Promise<T>, refused: T): Promise<T> => {
    if (running) return refused;
    running = true;
    setBusy(true);
    try {
      return await write();
    } finally {
      running = false;
      setBusy(false);
    }
  };
}
