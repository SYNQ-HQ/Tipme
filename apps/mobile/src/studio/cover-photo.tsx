import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  COVER_WORDS,
  FRAMING_NUDGE,
  coverHasPhoto,
  coverNeedsFraming,
  coverStatusLine,
  keepLiveShown,
  liveChangedAfter,
} from '@/app/dashboard/studio/style-tab-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { COVER_LIMITS } from '@/lib/cover-upload';
import { usePrivatePhoto } from '@/lib/use-private-photo';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import type { CoverPick } from './use-cover-pick';

/**
 * The person's own cover photo (cover-picker.tsx on the website): the draft one, else the live one.
 * Nothing goes live until Publish; the line under it says what Publish will do.
 */
export function CoverPhoto({
  editor,
  pick,
  asked,
  onAsked,
}: {
  editor: StudioEditorModel;
  pick: CoverPick;
  /** The check's "Add a photo" brought them here: open the chooser at once. */
  asked: boolean;
  onAsked: () => void;
}) {
  const t = useTheme();
  const { draft, readOnly, studio, profile, coverPickerRef } = editor;
  const { draftCover, coverBusy } = studio;
  const [error, setError] = useState('');
  const off = coverBusy || readOnly;

  useEffect(() => {
    if (!asked) return;
    coverPickerRef.current?.choose();
    onAsked();
  }, [asked, onAsked, coverPickerRef]);

  const live = Boolean(profile.coverChoice?.hasPhoto);
  const liveKey = profile.cover?.kind === 'photo' ? profile.cover.path : 'live';
  const replaced = draftCover?.action === 'replace' ? draftCover.version : null;
  const shown = coverHasPhoto(draftCover, live);
  const photo = usePrivatePhoto(
    !shown ? null : replaced === null ? liveKey : `draft:${replaced}`,
    replaced === null ? '/v1/me/cover' : `/v1/me/studio-cover/${replaced}/band`,
  );

  const act = async (write: () => Promise<boolean | null>, failed: string) => {
    setError('');
    // Null: refused while another write is on its way. Nothing happened, nothing to say.
    if ((await write()) === false) setError(failed);
  };
  const keep = keepLiveShown(draftCover, live);
  const nudge = coverNeedsFraming(draft, studio.coverFraming);
  return (
    <>
      <ImagePicker
        kind="cover"
        frame
        phoneFrame
        hasImage={shown}
        tile={
          shown ? (
            <View
              style={[
                styles.ring,
                {
                  borderColor:
                    pick.key === 'photo' ? t.sheetLink : 'transparent',
                },
              ]}
            >
              <View style={[styles.band, { backgroundColor: t.sheetTile }]}>
                {photo.state === 'ready' && (
                  <Image
                    source={photo.url}
                    contentFit="cover"
                    style={StyleSheet.absoluteFill}
                  />
                )}
              </View>
            </View>
          ) : null
        }
        limits={COVER_LIMITS}
        onSave={async (picture, framing) => {
          setError('');
          const outcome = await studio.cover.upload(picture, framing);
          // A photo sent from here is the cover, whatever was chosen before.
          if (outcome.ok) pick.setType('yours');
          return outcome;
        }}
        remove={{
          label: COVER_WORDS.remove,
          onRemove: () =>
            void act(studio.cover.remove, COVER_WORDS.removeFailed),
        }}
        status={
          coverStatusLine(
            draftCover,
            live,
            liveChangedAfter(draftCover, studio.liveCoverChangedAt),
          ) ?? ''
        }
        error={error}
        disabled={off}
        handleRef={coverPickerRef}
        onActiveChange={editor.setCoverPickerBusy}
      />
      <View style={styles.acts}>
        {keep && (
          <Button
            label={COVER_WORDS.keepLive}
            kind="quiet"
            small
            disabled={off}
            onPress={() =>
              void act(studio.cover.keepLive, COVER_WORDS.keepFailed)
            }
          />
        )}
        {nudge && (
          <Button
            label={FRAMING_NUDGE}
            kind="quiet"
            small
            disabled={off}
            onPress={() => coverPickerRef.current?.choose('phone')}
          />
        )}
        {pick.photo && draft.cover !== 'yours' && (
          <Button
            label="Use your photo"
            kind="quiet"
            small
            onPress={() => pick.setType('yours')}
          />
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  ring: { width: '100%', borderWidth: 3, borderRadius: 20, padding: 3 },
  band: {
    width: '100%',
    aspectRatio: 2240 / 600,
    overflow: 'hidden',
    borderRadius: 14,
  },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
});
