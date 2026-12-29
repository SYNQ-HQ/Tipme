import { useState } from 'react';
import {
  COVER_WORDS,
  coverHasPhoto,
  coverNeedsFraming,
  coverStatusLine,
  keepLiveShown,
  liveChangedAfter,
} from '@/app/dashboard/studio/style-tab-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import type {
  PickerFraming,
  PickerOutcome,
} from '@/components/image-picker/image-picker';
import { usePrivatePhoto } from '@/lib/use-private-photo';
import type { CoverPick } from './use-cover-pick';

/**
 * The person's own cover photo (cover-picker.tsx on the website): the draft one, else the live one, what can
 * be done to it, and the line that says what Publish will do. Nothing goes live until then.
 */
export function useCoverPhoto(editor: StudioEditorModel, pick: CoverPick) {
  const { draft, readOnly, studio, profile } = editor;
  const { draftCover, coverBusy } = studio;
  const [error, setError] = useState('');
  const live = Boolean(profile.coverChoice?.hasPhoto);
  const liveKey = profile.cover?.kind === 'photo' ? profile.cover.path : 'live';
  const replaced = draftCover?.action === 'replace' ? draftCover.version : null;
  const has = coverHasPhoto(draftCover, live);
  const photo = usePrivatePhoto(
    !has ? null : replaced === null ? liveKey : `draft:${replaced}`,
    replaced === null ? '/v1/me/cover' : `/v1/me/studio-cover/${replaced}/band`,
  );
  const act = async (write: () => Promise<boolean | null>, failed: string) => {
    setError('');
    // Null: refused while another write is on its way. Nothing happened, nothing to say.
    if ((await write()) === false) setError(failed);
  };
  return {
    has,
    url: photo.state === 'ready' ? photo.url : null,
    error,
    off: coverBusy || readOnly,
    status:
      coverStatusLine(
        draftCover,
        live,
        liveChangedAfter(draftCover, studio.liveCoverChangedAt),
      ) ?? '',
    /** The live photo can be kept instead of the draft's change to it. */
    keeps: keepLiveShown(draftCover, live),
    /** On phones this style shows a tall part of the photo that nobody has placed yet. */
    unplaced: coverNeedsFraming(draft, studio.coverFraming),
    save: async (
      picture: Blob,
      framing?: PickerFraming,
    ): Promise<PickerOutcome> => {
      setError('');
      const outcome = await studio.cover.upload(picture, framing);
      // A photo sent from here is the cover, whatever was chosen before.
      if (outcome.ok) pick.setType('yours');
      return outcome;
    },
    remove: () => void act(studio.cover.remove, COVER_WORDS.removeFailed),
    keep: () => void act(studio.cover.keepLive, COVER_WORDS.keepFailed),
  };
}
