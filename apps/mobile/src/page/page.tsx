import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  STUDIO_STYLES,
  type MyProfile,
  type StudioStyleId,
} from '@tipme/contracts';
import {
  usePageState,
  usePhoto,
} from '@/app/dashboard/settings/sections/use-my-page';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { hasAvatar } from '@/lib/avatar-source';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import { editorFrom } from '@/lib/link-editor';
import { apiFetch } from '@/lib/session-client';
import { useSiteHost } from '@/lib/site-host';
import { STANDARD_TIP_AMOUNTS } from '@/lib/tip-amounts';
import { WEB_ORIGIN } from '~/native/config';
import { changed } from '~/pad/beside';
import { usePad } from '~/pad/room';
import { CoverSheet } from '~/settings/cover-sheet';
import { Moves } from '~/settings/moves';
import { Words } from '~/settings/parts';
import { Avatar } from '~/ui/avatar';
import { ListRow, ListSwitch, Section } from '~/ui/list';
import { Notice } from '~/ui/parts';
import { buzz, TextButton } from '~/ui/press';
import { PicturePull } from '~/ui/picture-pull';
import { Screen } from '~/ui/screen';
import { seeOnWeb } from '~/ui/see';
import { useTheme } from '~/ui/theme';
import { copyLink } from '~/ui/toast';
import { Txt } from '~/ui/type';

interface Studio {
  access?: string;
  draft?: { style?: StudioStyleId };
  published?: { style?: StudioStyleId } | null;
}

/** Page: what people see of someone, whether they can open it, and a page for each thing that changes it. */
export function Page() {
  const t = useTheme();
  const pad = usePad();
  const { profile, setProfile } = useRecipient();
  const host = useSiteHost().replace(/^www\./, '');
  const state = usePageState();
  const studio = usePanel<Studio>('/v1/me/studio', { resync: false });
  const [cover, setCover] = useState(false);
  const { reload: readStudio } = studio;
  const reload = useCallback(async () => {
    const [fresh] = await Promise.all([
      apiFetch<MyProfile>('/v1/me/profile'),
      readStudio(),
    ]);
    changed('/dashboard/page');
    if (fresh.ok) setProfile(fresh.data);
  }, [readStudio, setProfile]);
  // Back from Design: what was published there shows here.
  const been = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (been.current) void readStudio();
      been.current = true;
    }, [readStudio]),
  );
  const link = `${host}/@${profile.handle}`;
  const style = studio.data?.published?.style ?? studio.data?.draft?.style;
  const amounts = (profile.tipAmounts ?? STANDARD_TIP_AMOUNTS).presetsMinor
    .map(Number)
    .sort((a, b) => a - b);
  const [least, most] = [amounts[0], amounts.at(-1)];
  const links = editorFrom(profile).rows.length;
  const takeBack =
    profile.usernameTakeBack?.kind === 'current'
      ? profile.usernameTakeBack
      : null;
  return (
    <Screen
      title="Page"
      testID="page-tab"
      reads={[{ reload }]}
      // On an iPad it is in sight, beside this.
      act={
        pad
          ? null
          : {
              label: 'See your page',
              icon: 'eye',
              onPress: () => seeOnWeb(`/@${profile.handle}`),
            }
      }
    >
      <Moves />
      {takeBack && (
        <Notice
          title="Choose a new username"
          body={`TipMe needs @${takeBack.handle} back by ${dateOf(takeBack.dueAt)}. A new one won’t use up any of your changes.`}
          action={{ label: 'Choose', href: '/dashboard/page/username' }}
        />
      )}
      <Photo />
      <View style={styles.who}>
        <Txt kind="lead" center>
          {profile.displayName}
        </Txt>
        <View>
          <TextButton
            label={
              <Txt kind="small" color={t.cardQuiet}>
                {link}
              </Txt>
            }
            accessibilityLabel={`Copy link, ${link}`}
            onPress={() => void copyLink(`${WEB_ORIGIN}/@${profile.handle}`)}
          />
        </View>
      </View>
      <Section>
        <ListRow title="Name and bio" href="/dashboard/page/about" />
        <ListRow
          title="Username"
          value={`@${profile.handle}`}
          href="/dashboard/page/username"
        />
        <ListRow
          title="Links"
          value={links > 0 ? String(links) : 'None'}
          href="/dashboard/page/links"
        />
        <ListRow
          title="Tip amounts"
          value={
            <Words
              of={
                least === most
                  ? formatNaira(String(least))
                  : `${formatNaira(String(least))} to ${formatNaira(String(most))}`
              }
            />
          }
          href="/dashboard/page/amounts"
        />
        <ListRow
          title="Your thank-you"
          small={profile.thanks?.line || 'Not written yet'}
          lines={2}
          href="/dashboard/page/thanks"
        />
      </Section>
      <Section>
        {studio.failedStatus === 404 ||
        (studio.data && studio.data.access !== 'edit') ? (
          // The cover lives in Design; while that is off it has nowhere else.
          <ListRow title="Cover" chev onPress={() => setCover(true)} />
        ) : (
          <ListRow
            title="Design"
            value={style && STUDIO_STYLES[style]?.name}
            href="/dashboard/studio"
          />
        )}
      </Section>
      <Section
        foot={
          state.error ||
          (profile.suspended
            ? 'TipMe has paused your page, so it can’t go live for now.'
            : state.live
              ? 'People can open it and tip you.'
              : 'Nobody can open it or tip you.')
        }
        bad={Boolean(state.error)}
      >
        <ListSwitch
          label="Page is live"
          value={state.live}
          busy={state.busy}
          disabled={state.blocked}
          onChange={async () => {
            if (!(await state.toggle())) buzz.refused();
          }}
        />
      </Section>
      <CoverSheet open={cover} onClose={() => setCover(false)} />
    </Screen>
  );
}

const FACE = Platform.OS === 'android' ? 104 : 96;

/** The photo, with a pen on its edge: pressed, what can be done with it. */
function Photo() {
  const { profile } = useRecipient();
  const photo = usePhoto();
  const shown = hasAvatar(profile.avatarPath ?? null);
  const face = (
    <Avatar
      who={{
        name: profile.displayName,
        avatarPath: profile.avatarPath ?? null,
      }}
      size={FACE}
    />
  );
  // An API from before photos doesn't send it.
  if (!('avatarPath' in profile))
    return <View style={styles.photo}>{face}</View>;
  return (
    <ImagePicker
      kind="photo"
      hasImage={shown}
      tile={face}
      limits=""
      error={photo.error}
      disabled={photo.busy}
      onSave={photo.save}
      around={(picture, { choose, take, saving }) => {
        const busy = saving || photo.busy;
        return (
          <View style={styles.photo}>
            <PicturePull
              what="photo"
              has={shown}
              busy={busy}
              choose={choose}
              take={take}
              remove={() => void photo.removePhoto()}
            >
              {picture}
            </PicturePull>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  photo: { alignSelf: 'center', width: FACE },
  who: { alignItems: 'center', marginBottom: 4 },
});
