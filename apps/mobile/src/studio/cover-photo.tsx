import { Image } from 'expo-image';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  COVER_WORDS,
  FRAMING_NUDGE,
} from '@/app/dashboard/studio/style-tab-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { COVER_LIMITS } from '@/lib/cover-upload';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { useCoverPhoto } from './use-cover-photo';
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
  const { draft, coverPickerRef } = editor;
  const own = useCoverPhoto(editor, pick);

  useEffect(() => {
    if (!asked) return;
    coverPickerRef.current?.choose();
    onAsked();
  }, [asked, onAsked, coverPickerRef]);

  return (
    <>
      <ImagePicker
        kind="cover"
        frame
        phoneFrame
        hasImage={own.has}
        tile={
          own.has ? (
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
                {own.url && (
                  <Image
                    source={own.url}
                    contentFit="cover"
                    style={StyleSheet.absoluteFill}
                  />
                )}
              </View>
            </View>
          ) : null
        }
        limits={COVER_LIMITS}
        onSave={own.save}
        remove={{ label: COVER_WORDS.remove, onRemove: own.remove }}
        status={own.status}
        error={own.error}
        disabled={own.off}
        handleRef={coverPickerRef}
        onActiveChange={editor.setCoverPickerBusy}
      />
      <View style={styles.acts}>
        {own.keeps && (
          <Button
            label={COVER_WORDS.keepLive}
            kind="quiet"
            small
            disabled={own.off}
            onPress={own.keep}
          />
        )}
        {own.unplaced && (
          <Button
            label={FRAMING_NUDGE}
            kind="quiet"
            small
            disabled={own.off}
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
