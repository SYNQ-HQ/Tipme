import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { COVER_ANIMATIONS, COVER_COLOURS } from '@tipme/contracts';
import {
  COVER_WORDS,
  FRAMING_NUDGE,
  coverChoices,
} from '@/app/dashboard/studio/style-tab-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { ImagePicker } from '@/components/image-picker/image-picker';
import {
  draftPreview,
  takesColours,
  type CoverDraft,
} from '@/lib/cover-choice';
import { COVER_LIMITS } from '@/lib/cover-upload';
import {
  HEART_COVERS,
  PICTURE_COVERS,
  coverKey,
  movingHint,
  movingLocked,
} from '@/lib/redesign-studio';
import { CoverPicture } from '~/settings/cover-picture';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Chips } from '~/ui/parts';
import { Pull } from '~/ui/pull';
import { useTheme } from '~/ui/theme';
import { Tile, TileRow } from '~/ui/tiles';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { MOTIONS, Simple } from './cover';
import { Dot, Dots } from './style-part';
import { useCoverPhoto } from './use-cover-photo';
import { movingCover, type CoverPick } from './use-cover-pick';

/** Cover: a photo of their own first, then TipMe's, a row to swipe for each kind. */
export function CoverPart({
  editor,
  pick,
}: {
  editor: StudioEditorModel;
  pick: CoverPick;
}) {
  const t = useTheme();
  const { draft, plan, profile } = editor;
  const { chosen, key } = pick;
  const pro = plan === 'pro';
  const moving = key.startsWith('moving:');
  const hint = movingHint(moving ? chosen.animation : null, plan);

  /** One of TipMe's covers, drawn as the page would show it. */
  const tile = (name: string, look: CoverDraft, locked = false) => {
    const own = coverKey('yours', look, false);
    return (
      <Tile
        key={own}
        name={name}
        label={locked ? `${name}, comes with Pro` : name}
        picked={key === own}
        locked={locked}
        onPick={() => {
          if (locked) say(movingLocked(name));
          else if (key !== own) pick.choose(look);
        }}
      >
        <CoverPicture
          cover={draftPreview(look, profile.handle, profile.plan)}
          style={StyleSheet.absoluteFill}
        />
      </Tile>
    );
  };
  const design = (d: { id: string; name: string }) =>
    tile(d.name, { design: d.id, colour: chosen.colour });
  const colours = (
    value: string | null,
    onChange: (colour: string) => void,
    own?: () => void,
  ) => (
    <Dots name="Colour">
      {own && (
        <Dot
          name="Its own"
          fill={null}
          icon="undo"
          picked={value === null}
          onPress={own}
        />
      )}
      {COVER_COLOURS.map((colour) => (
        <Dot
          key={colour.id}
          name={colour.name}
          fill={colour.base}
          picked={value === colour.id}
          onPress={() => onChange(colour.id)}
        />
      ))}
    </Dots>
  );

  return (
    <View style={styles.all}>
      <OwnPhoto editor={editor} pick={pick} />
      <TileRow name="Pictures">{PICTURE_COVERS.map(design)}</TileRow>
      <TileRow name={pro ? 'Moving' : 'Moving, Pro'}>
        {COVER_ANIMATIONS.map((a) =>
          tile(a.name, movingCover(a.id, chosen, pro), a.pro && !pro),
        )}
      </TileRow>
      {hint && (
        <Txt kind="tiny" color={t.cardQuiet} style={styles.foot}>
          {hint}
        </Txt>
      )}
      {pro && moving && (
        <>
          <View style={styles.motion}>
            <Chips
              fill
              label="How it plays"
              value={chosen.motion ?? 'once'}
              options={MOTIONS}
              onChange={(motion) => pick.choose({ ...chosen, motion })}
            />
          </View>
          {colours(
            chosen.animationColour ?? null,
            (animationColour) => pick.choose({ ...chosen, animationColour }),
            () => pick.choose({ ...chosen, animationColour: null }),
          )}
        </>
      )}
      <TileRow name="Hearts">
        {[
          tile('TipMe picks', { design: null, colour: chosen.colour }),
          ...HEART_COVERS.map(design),
        ]}
      </TileRow>
      {key.startsWith('design:') &&
        takesColours(chosen.design) &&
        colours(chosen.colour, (colour) => pick.choose({ ...chosen, colour }))}
      <TileRow name="Simple">
        {coverChoices(draft.style)
          .filter((c) => c.value !== 'yours')
          .map((c) => (
            <Tile
              key={c.value}
              name={c.label}
              picked={key === c.value}
              onPick={() => pick.setType(c.value)}
            >
              <Simple plain={c.value === 'plain'} colour={editor.accentHex} />
            </Tile>
          ))}
      </TileRow>
    </View>
  );
}

/** Their own photo: chosen from the phone, or a menu of what can be done with the one there is. */
function OwnPhoto({
  editor,
  pick,
}: {
  editor: StudioEditorModel;
  pick: CoverPick;
}) {
  const t = useTheme();
  const own = useCoverPhoto(editor, pick);
  return (
    <ImagePicker
      kind="cover"
      frame
      phoneFrame
      hasImage={own.has}
      tile={null}
      limits={COVER_LIMITS}
      onSave={own.save}
      status={own.status}
      error={own.error}
      disabled={own.off}
      handleRef={editor.coverPickerRef}
      onActiveChange={editor.setCoverPickerBusy}
      around={(_, { choose, saving }) => (
        <Section>
          {own.has ? (
            <Pull
              groups={[
                [
                  {
                    label: 'Use your photo',
                    on: pick.key === 'photo',
                    onPress: () => pick.setType('yours'),
                  },
                ],
                [
                  { label: 'Change photo', icon: 'photo', onPress: choose },
                  ...(own.unplaced
                    ? [
                        {
                          label: FRAMING_NUDGE,
                          icon: 'phone' as const,
                          onPress: () =>
                            editor.coverPickerRef.current?.choose('phone'),
                        },
                      ]
                    : []),
                  ...(own.keeps
                    ? [
                        {
                          label: COVER_WORDS.keepLive,
                          icon: 'undo' as const,
                          onPress: own.keep,
                        },
                      ]
                    : []),
                ],
                [
                  {
                    label: COVER_WORDS.remove,
                    icon: 'trash',
                    bad: true,
                    onPress: own.remove,
                  },
                ],
              ]}
            >
              <ListRow
                title="Your photo"
                before={
                  <View style={[styles.photo, { backgroundColor: t.tile }]}>
                    {own.url && (
                      <Image
                        source={own.url}
                        contentFit="cover"
                        style={StyleSheet.absoluteFill}
                      />
                    )}
                  </View>
                }
                end={
                  pick.key === 'photo' ? (
                    <Icon name="check" color={t.link} size={17} width={3} />
                  ) : (
                    <Icon
                      name="updown"
                      color={t.cardQuiet}
                      size={12}
                      width={3}
                    />
                  )
                }
                role="button"
                busy={saving}
              />
            </Pull>
          ) : (
            <ListRow
              icon="photo"
              title={saving ? 'Saving your photo…' : 'Use your own photo'}
              chev
              busy={saving}
              disabled={own.off}
              onPress={choose}
            />
          )}
        </Section>
      )}
    />
  );
}

const styles = StyleSheet.create({
  all: { paddingBottom: 8 },
  foot: { marginTop: 6 },
  motion: { marginTop: 14 },
  photo: { width: 64, height: 32, borderRadius: 8, overflow: 'hidden' },
});
