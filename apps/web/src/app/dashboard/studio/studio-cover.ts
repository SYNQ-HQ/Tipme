// The cover photo chosen in Page Studio (spec 2026-12-07-studio-cover-upload §4.2–4.4): its three
// writes, and what the editor takes from each answer. Plain TypeScript with relative imports, so
// its unit test runs in Node (test/studio-cover-picker.test.mjs).
import type {
  CoverDesignChoice,
  MyStudio,
  StudioCheckResult,
} from '@tipme/contracts';
import type { PickerFraming } from '@/components/image-picker/image-picker';
import { sendCover } from '../../../lib/cover-upload.ts';
import {
  pickerFailure,
  type PickerOutcome,
} from '../../../lib/photo-errors.ts';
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
 * One of TipMe's own covers (`PUT /v1/me/studio/cover-design`): the draft until Publish. `code` says
 * why it was refused (`COVER_DESIGN_PRO_REQUIRED` on Free).
 */
export async function chooseDraftCover(
  choice: CoverDesignChoice,
): Promise<{ ok: true; studio: MyStudio } | { ok: false; code: string }> {
  const result = await apiFetch<MyStudio>('/v1/me/studio/cover-design', {
    method: 'PUT',
    body: choice,
  });
  return result.ok
    ? { ok: true, studio: result.data }
    : { ok: false, code: result.code };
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

/** Where the editor's cover writes go: the routes above, and reading the Studio again. */
export interface CoverSend {
  upload: typeof uploadStudioCover;
  remove(): Promise<MyStudio | null>;
  keepLive(): Promise<MyStudio | null>;
  choose: typeof chooseDraftCover;
  read(): Promise<MyStudio | null>;
}

const COVER_SEND: CoverSend = {
  upload: uploadStudioCover,
  remove: removeDraftCover,
  keepLive: keepLiveCover,
  choose: chooseDraftCover,
  read: async () => {
    const result = await apiFetch<MyStudio>('/v1/me/studio');
    return result.ok ? result.data : null;
  },
};

/**
 * The editor's cover writes (final review I2): ONE gate per editor, made once by
 * `useStudioDraft`, not per picker. Leaving the Style tab or Your cover mid-upload unmounts the
 * picker; the write goes on, and a picker mounted again can't start a second one (refused, as
 * `oneAtATime`), Publish and Discard wait (`setBusy` is the editor's `coverBusy`), and the
 * preview's file input stays away.
 *
 * Only the newest answer is taken: every write and every refresh takes a ticket when it is sent,
 * and an answer whose ticket isn't the newest any more (a refresh's read overtaken by an upload)
 * is ignored, so an older draft cover can't replace a newer one. A refresh isn't sent while a
 * write is on its way: that write's answer carries the same facts.
 *
 * Refused writes: `upload` answers the picker's BUSY failure, `remove` and `keepLive` null
 * (nothing happened, nothing to say).
 */
export function coverWrites({
  adopt,
  setBusy,
  send = COVER_SEND,
}: {
  adopt(facts: CoverFacts): void;
  setBusy(busy: boolean): void;
  send?: CoverSend;
}) {
  let running = false;
  const gate = oneAtATime((busy) => {
    running = busy;
    setBusy(busy);
  });
  let newest = 0;
  const ticket = () => {
    const mine = ++newest;
    return (studio: MyStudio) => {
      if (mine === newest) adopt(coverFacts(studio));
    };
  };
  const studioWrite = (write: () => Promise<MyStudio | null>) =>
    gate<boolean | null>(async () => {
      const take = ticket();
      const studio = await write();
      if (studio) take(studio);
      return studio !== null;
    }, null);
  return {
    /** Whether a cover write is on its way now (Publish and Discard refuse meanwhile). */
    busy: () => running,
    upload: (picture: Blob, framing?: PickerFraming) =>
      gate<PickerOutcome>(async () => {
        const take = ticket();
        const sent = await send.upload(picture, framing);
        if (!sent.ok) return sent.outcome;
        take(sent.studio);
        return { ok: true };
      }, pickerFailure('BUSY')),
    remove: () => studioWrite(send.remove),
    keepLive: () => studioWrite(send.keepLive),
    /** Null when another cover write is on its way: nothing was sent, so ask again after it. */
    choose: (choice: CoverDesignChoice) =>
      gate<{ ok: true } | { ok: false; code: string } | null>(async () => {
        const take = ticket();
        const sent = await send.choose(choice);
        if (!sent.ok) return sent;
        take(sent.studio);
        return { ok: true };
      }, null),
    /** Reads the Studio again (the live cover changed elsewhere): its facts, if still newest. */
    refresh: async () => {
      if (running) return;
      const take = ticket();
      const studio = await send.read();
      if (studio) take(studio);
    },
  };
}

export type CoverWrites = ReturnType<typeof coverWrites>;
