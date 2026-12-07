'use client';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { StudioDraftCover } from '@tipme/contracts';
import { Button } from '@tipme/ui';
import {
  ImagePicker,
  type ImagePickerHandle,
  type PickerFraming,
  type PickerOutcome,
} from '@/components/image-picker/image-picker';
import { COVER_LIMITS } from '@/lib/cover-upload';
import { usePrivatePhoto } from '@/lib/use-private-photo';
import {
  COVER_WORDS,
  FRAMING_NUDGE,
  coverHasPhoto,
  coverStatusLine,
  keepLiveShown,
  liveChangedAfter,
} from './style-tab-model';

/** What the editor hands the Style tab's cover picker (`useStudioDraft`'s cover facts and writes). */
export interface CoverPickerProps {
  draftCover: StudioDraftCover;
  /** Whether the live page has a cover photo now (the profile's `coverChoice.hasPhoto`). */
  liveHasPhoto: boolean;
  /** The live photo's path, which carries its version: the tile reads it again when it changes. */
  liveKey: string | null;
  liveCoverChangedAt: string | null;
  /** The editor's writes (`useStudioDraft`'s `cover`): refused while one is on its way. */
  upload(picture: Blob, framing?: PickerFraming): Promise<PickerOutcome>;
  /** "Remove photo": false when the server didn't do it, null when refused (another write). */
  remove(): Promise<boolean | null>;
  /** "Keep my live cover": false when the server didn't do it, null when refused. */
  keepLive(): Promise<boolean | null>;
  /**
   * A cover write on its way, from the editor's one gate (final review I2), not this picker's:
   * it outlives the picker, so one mounted again mid-write still has its buttons off.
   */
  busy?: boolean;
  /** Opens the picker from elsewhere (the editor's `coverPickerRef`). */
  handleRef?: RefObject<ImagePickerHandle | null>;
  /** Told when the picker itself is positioning or saving a picture (it can't take a file). */
  onBusy?(busy: boolean): void;
}

/**
 * The Style tab's cover photo (spec 2026-12-07-studio-cover-upload §4.4), under Your cover: the
 * picker with both frames, whose tile shows the draft cover, else the live one. Nothing goes live
 * until Publish; the line under it says what Publish will do. "Keep my live cover" forgets the
 * draft. The framing nudge opens the picker on its "On phones" frame.
 */
export function StudioCoverPicker({
  draftCover,
  liveHasPhoto,
  liveKey,
  liveCoverChangedAt,
  upload,
  remove,
  keepLive,
  busy = false,
  handleRef,
  onBusy,
  nudge,
  readOnly,
}: CoverPickerProps & {
  /** The framing nudge (addendum A6): a photo-led style showing an automatic phone crop. */
  nudge: boolean;
  readOnly: boolean;
}) {
  const ownHandle = useRef<ImagePickerHandle>(null);
  const picker = handleRef ?? ownHandle;
  const button = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState('');
  /** The picker itself positioning or saving a picture. */
  const [active, setActive] = useState(false);
  const tellBusy = useRef(onBusy);
  useEffect(() => {
    tellBusy.current = onBusy;
  });
  useEffect(() => {
    tellBusy.current?.(active);
  }, [active]);
  useEffect(() => () => tellBusy.current?.(false), []);
  /** After "Keep my live cover" its button is gone: focus goes back to the picker's. */
  const refocus = useRef(false);
  useEffect(() => {
    if (busy || !refocus.current) return;
    refocus.current = false;
    button.current?.focus();
  }, [busy]);

  // The tile: the draft photo from its private route, else the live one; none for a removal.
  const draftKey =
    draftCover?.action === 'replace' ? `draft:${draftCover.version}` : null;
  const shownKey = draftCover
    ? draftKey
    : liveHasPhoto
      ? (liveKey ?? 'live')
      : null;
  const photo = usePrivatePhoto(
    shownKey,
    draftCover?.action === 'replace'
      ? `/v1/me/studio-cover/${draftCover.version}/band`
      : '/v1/me/cover',
  );
  const src = photo.state === 'ready' ? photo.url : null;

  const act = async (write: () => Promise<boolean | null>, failed: string) => {
    setError('');
    // Refused while another write is on its way: nothing happened, nothing to say.
    const done = await write();
    if (done === null) return;
    if (done) refocus.current = true;
    else setError(failed);
  };
  const save = async (
    picture: Blob,
    framing?: PickerFraming,
  ): Promise<PickerOutcome> => {
    setError('');
    return upload(picture, framing);
  };

  return (
    <>
      <ImagePicker
        kind="cover"
        frame
        phoneFrame
        hasImage={coverHasPhoto(draftCover, liveHasPhoto)}
        tile={
          <div className="cover-preview">
            <div className="profile-cover" data-profile-cover="image">
              {src && (
                // A private blob of the owner's own photo: the image optimiser has no part in it.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} alt="" className="cover-preview__photo" />
              )}
            </div>
          </div>
        }
        limits={COVER_LIMITS}
        onSave={save}
        remove={{
          label: COVER_WORDS.remove,
          onRemove: () => void act(remove, COVER_WORDS.removeFailed),
        }}
        status={
          coverStatusLine(
            draftCover,
            liveHasPhoto,
            liveChangedAfter(draftCover, liveCoverChangedAt),
          ) ?? ''
        }
        error={error}
        disabled={busy || readOnly}
        buttonRef={button}
        handleRef={picker}
        onActiveChange={setActive}
      />
      {(keepLiveShown(draftCover, liveHasPhoto) || nudge) && (
        <div className="pst-cover-actions">
          {keepLiveShown(draftCover, liveHasPhoto) && (
            <Button
              variant="quiet"
              disabled={busy || readOnly}
              onClick={() => void act(keepLive, COVER_WORDS.keepFailed)}
            >
              {COVER_WORDS.keepLive}
            </Button>
          )}
          {nudge && (
            <Button
              variant="quiet"
              data-nudge="phone"
              disabled={busy || readOnly}
              onClick={() => picker.current?.choose('phone')}
            >
              {FRAMING_NUDGE}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
