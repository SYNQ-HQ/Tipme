import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  COVER_ANIMATIONS,
  COVER_COLOURS,
  COVER_DESIGNS,
  type MyProfile,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { ImagePicker } from '@/components/image-picker/image-picker';
import {
  automaticLabel,
  choiceBody,
  differsFromSaved,
  draftFromChoice,
  draftPreview,
  takesColours,
  type CoverDraft,
} from '@/lib/cover-choice';
import { COVER_LIMITS, sendCover } from '@/lib/cover-upload';
import { apiFetch, apiUrl } from '@/lib/session-client';
import { Problem, Slip } from '~/ui/parts';
import { Button, Press } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import type { Job } from './about-sheet';
import { CoverPicture } from './cover-picture';
import { Pick, Soft } from './parts';

const FREE = COVER_ANIMATIONS.filter((a) => !a.pro).map((a) => a.name);
const freeNames = (word: 'and' | 'or') =>
  `${FREE.slice(0, -1).join(', ')} ${word} ${FREE.at(-1)}`;

/**
 * The person's own cover photo, from the route that answers only them, live page or not. It takes the
 * session, so it is fetched as they are and shown from the phone.
 */
function useOwnCover(key: string | null): { uri: string } | 'failed' | null {
  const [read, setRead] = useState<{ key: string; uri: string | null } | null>(
    null,
  );
  useEffect(() => {
    if (!key) return;
    let current = true;
    const take = async () => {
      const response = await fetch(apiUrl('/v1/me/cover'), {
        credentials: 'include',
      });
      if (!response.ok) return null;
      const file = new File(Paths.cache, `cover-${Date.now()}`);
      file.create({ overwrite: true });
      file.write(new Uint8Array(await response.arrayBuffer()));
      return file.uri;
    };
    void take()
      .catch(() => null)
      .then((uri) => {
        if (current) setRead({ key, uri });
      });
    return () => {
      current = false;
    };
  }, [key]);
  if (!read || read.key !== key) return null;
  return read.uri ? { uri: read.uri } : 'failed';
}

/** The page's cover, where Design my page is off (components/account/cover-settings.tsx on the website). */
export function CoverSheet({ open, onClose }: Job) {
  const { profile, setProfile } = useRecipient();
  const choice = profile.coverChoice;
  const pro = profile.plan === 'pro';
  const hasPhoto = Boolean(choice?.hasPhoto);
  const saved = draftFromChoice(choice, pro);
  const [draft, setDraft] = useState<CoverDraft>(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // What they reached for that comes with Pro.
  const [tried, setTried] = useState<string | null>(null);
  const photo = useOwnCover(
    hasPhoto
      ? profile.cover?.kind === 'photo'
        ? profile.cover.path
        : 'photo'
      : null,
  );
  if (!choice) return null;

  const cover = (one: CoverDraft) =>
    draftPreview(one, profile.handle, profile.plan);
  const dirty = differsFromSaved(draft, draftFromChoice(choice), pro);
  const apply = (next: CoverDraft) => {
    setError('');
    setTried(null);
    setDraft(next);
  };
  const run = async <T,>(job: () => Promise<T>) => {
    setBusy(true);
    setError('');
    const done = await job();
    setBusy(false);
    return done;
  };
  const save = async () => {
    const result = await run(() =>
      apiFetch<MyProfile>('/v1/me/cover-design', {
        method: 'PUT',
        body: choiceBody(draft, pro),
      }),
    );
    if (result.ok) {
      setProfile(result.data);
      say('Saved');
    } else if (result.code === 'COVER_DESIGN_PRO_REQUIRED') {
      // The plan changed under the page: the saved cover stays, and the choice goes back to it.
      setError('This cover choice is part of TipMe Pro.');
      setDraft(saved);
    } else setError('We couldn’t save that. Please try again.');
  };
  const removePhoto = async () => {
    const result = await run(() =>
      apiFetch<MyProfile>('/v1/me/cover', { method: 'DELETE' }),
    );
    if (result.ok) {
      setProfile(result.data);
      say('Cover removed.');
    } else setError('We couldn’t remove that. Please try again.');
  };

  const animation = draft.animation ?? null;
  const animationName = COVER_ANIMATIONS.find((a) => a.id === animation)?.name;
  const name =
    animationName ??
    COVER_DESIGNS.find((d) => d.id === draft.design)?.name ??
    '';
  const motion = draft.motion ?? 'once';
  const colourOf = pro ? (draft.animationColour ?? null) : null;
  const hint =
    tried === 'loop'
      ? 'Slow loop comes with Pro. On Free, animated covers play once when your page opens.'
      : tried
        ? `${tried} comes with Pro. Free includes ${freeNames('and')}.`
        : animation &&
            !pro &&
            COVER_ANIMATIONS.some((a) => a.id === animation && a.pro)
          ? `Your page is on Free, so ${animationName} shows as a still picture. Choose ${freeNames('or')} to play it.`
          : animation
            ? pro
              ? 'You choose. Slow loop keeps moving until someone starts tipping.'
              : 'On Free, animated covers play once when your page opens.'
            : '';
  const colours = COVER_COLOURS.map((colour) => ({
    id: colour.id as string,
    name: colour.name,
    label: colour.name,
    dot: colour.base,
  }));
  return (
    <Sheet
      open={open}
      title="Cover"
      busy={busy}
      onClose={onClose}
      testID="cover-sheet"
      footer={
        <Button
          label="Save cover"
          full
          busy={busy}
          disabled={!dirty}
          onPress={() => void save()}
        />
      }
    >
      <Soft>
        The wide image at the top of your page. Your own photo works best.
      </Soft>
      <ImagePicker
        kind="cover"
        hasImage={hasPhoto}
        tile={
          photo && photo !== 'failed' ? (
            <Image
              source={photo.uri}
              contentFit="cover"
              style={styles.preview}
              accessibilityElementsHidden
            />
          ) : (
            <CoverPicture cover={cover(draft)} style={styles.preview} />
          )
        }
        limits={COVER_LIMITS}
        onSave={async (picture, framing) => {
          const sent = await run(() =>
            sendCover<MyProfile>('/v1/me/cover', picture, framing),
          );
          if (!sent.ok) return sent.outcome;
          setProfile(sent.data);
          say('Cover saved.');
          return { ok: true };
        }}
        disabled={busy}
      />
      <Problem>{error}</Problem>
      {photo === 'failed' && (
        <Soft>
          Your cover is saved, but we couldn’t show a preview just now.
        </Soft>
      )}
      {hasPhoto && (
        <>
          <Slip>
            {`Your photo is showing on your page. ${
              name
                ? dirty
                  ? `${name} won’t show unless you remove the photo.`
                  : `${name} is saved. Remove the photo to show it.`
                : 'A design shows only when there is no photo.'
            }`}
          </Slip>
          <Button
            label="Remove photo"
            kind="quiet"
            full
            disabled={busy}
            onPress={() => void removePhoto()}
          />
        </>
      )}
      <Tiles
        label="Animated covers"
        tiles={COVER_ANIMATIONS.map((option) => ({
          id: option.id,
          name: option.name,
          pro: option.pro && !pro,
          on: animation === option.id,
          cover: cover({
            design: null,
            colour: draft.colour,
            animation: option.id,
            motion: 'once',
            animationColour: colourOf,
          }),
          choose: () =>
            // Looking is free; a Pro design explains itself and selects nothing.
            option.pro && !pro
              ? setTried(option.name)
              : apply({
                  design: null,
                  colour: draft.colour,
                  animation: option.id,
                  motion: pro ? motion : 'once',
                  animationColour: colourOf,
                }),
        }))}
      />
      {hint ? (
        <View accessibilityLiveRegion="polite">
          <Soft>{hint}</Soft>
        </View>
      ) : null}
      {animation && (
        <Pick
          label="How it plays"
          value={motion}
          onChange={(value) =>
            value === 'loop' && !pro
              ? setTried('loop')
              : apply({ ...draft, motion: value })
          }
          options={[
            { id: 'once', name: 'Plays once', label: 'Plays once' },
            {
              id: 'loop',
              name: pro ? 'Slow loop' : 'Slow loop, with Pro',
              label: pro ? 'Slow loop' : 'Slow loop · Pro',
            },
          ]}
        />
      )}
      {animation && pro && (
        <Pick
          label="Colour"
          value={draft.animationColour ?? ''}
          onChange={(id) => apply({ ...draft, animationColour: id || null })}
          options={[
            { id: '', name: 'Its own colours', label: 'Its own colours' },
            ...colours,
          ]}
        />
      )}
      <Tiles
        label="Or choose a design"
        tiles={[
          {
            id: '',
            name: 'Let TipMe pick',
            small: `Now: ${automaticLabel(profile.handle)}`,
            on: draft.design === null && !animation,
            cover: cover({ design: null, colour: draft.colour }),
            choose: () => apply({ design: null, colour: draft.colour }),
          },
          ...COVER_DESIGNS.map((design) => ({
            id: design.id as string,
            name: design.name,
            on: draft.design === design.id,
            cover: cover({ design: design.id, colour: draft.colour }),
            choose: () => apply({ design: design.id, colour: draft.colour }),
          })),
        ]}
      />
      {takesColours(draft.design) && (
        <Pick
          label="Colour"
          value={draft.colour}
          onChange={(colour) => apply({ ...draft, colour })}
          options={colours}
        />
      )}
      {!saved.design && !saved.animation && (
        <Soft>If you don’t choose, we’ll pick one for your page.</Soft>
      )}
    </Sheet>
  );
}

interface Tile {
  id: string;
  name: string;
  small?: string;
  /** Comes with Pro, and this page is on Free. */
  pro?: boolean;
  on: boolean;
  cover: ReturnType<typeof draftPreview>;
  choose: () => void;
}
function Tiles({ label, tiles }: { label: string; tiles: readonly Tile[] }) {
  const t = useTheme();
  return (
    <View>
      <Txt kind="small" weight={700} color={t.sheetInk} style={styles.legend}>
        {label}
      </Txt>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={styles.tiles}
      >
        {tiles.map((tile) => (
          <View key={tile.id} style={styles.tile}>
            <Press
              accessibilityRole="radio"
              accessibilityState={{ checked: tile.on }}
              accessibilityLabel={[
                tile.name,
                tile.pro ? 'Comes with Pro' : '',
                tile.small ?? '',
              ]
                .filter(Boolean)
                .join('. ')}
              onPress={tile.choose}
            >
              <CoverPicture
                cover={tile.cover}
                style={[
                  styles.thumb,
                  { borderColor: tile.on ? t.sheetInk : 'transparent' },
                ]}
              />
              <Txt kind="tiny" weight={700} color={t.sheetInk}>
                {tile.pro ? `${tile.name} · Pro` : tile.name}
              </Txt>
              {tile.small && (
                <Txt kind="tiny" color={t.sheetQuiet}>
                  {tile.small}
                </Txt>
              )}
            </Press>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', height: 96, borderRadius: 18 },
  legend: { marginTop: 18 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  tile: { flexGrow: 1, flexBasis: '45%', minWidth: 120 },
  thumb: { height: 62, marginBottom: 4, borderRadius: 14, borderWidth: 2.5 },
});
