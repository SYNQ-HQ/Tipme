import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SOCIAL_PLATFORMS } from '@tipme/contracts';
import {
  changesLeft,
  usePageState,
  usePhoto,
} from '@/app/dashboard/settings/sections/use-my-page';
import { useRecipient } from '@/components/account/recipient-context';
import { useStudioOn } from '@/components/dashboard-poster/lower/use-studio-on';
import {
  ImagePicker,
  PickerInitials,
} from '@/components/image-picker/image-picker';
import { hasAvatar } from '@/lib/avatar-source';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import { editorFrom, shownLinks } from '@/lib/link-editor';
import type { SettingsSheet } from '@/lib/redesign-settings';
import { useSiteHost } from '@/lib/site-host';
import { STANDARD_TIP_AMOUNTS } from '@/lib/tip-amounts';
import { WEB_ORIGIN } from '~/native/config';
import { Avatar } from '~/ui/avatar';
import { Columns, Notice, Panel, Problem, Stack, SwitchRow } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { About } from './about-sheet';
import { Amounts } from './amounts-sheet';
import { CoverPicture } from './cover-picture';
import { CoverSheet } from './cover-sheet';
import { Links } from './links-sheet';
import { Fresh, Price, SetRow, Words } from './parts';
import { Username } from './username-sheet';

/** My page: what people see, whether they can open it, and the small jobs that change it. */
export function SettingsPage({
  sheet,
  open,
}: {
  sheet: SettingsSheet | null;
  open: (sheet: SettingsSheet | null) => void;
}) {
  const { profile } = useRecipient();
  const studioOn = useStudioOn(profile.plan);
  const state = usePageState();
  const photo = usePhoto();
  const [cover, setCover] = useState(false);
  const shown = hasAvatar(profile.avatarPath ?? null);
  const amounts = profile.tipAmounts ?? STANDARD_TIP_AMOUNTS;
  const { rows } = editorFrom(profile);
  const takeBack =
    profile.usernameTakeBack?.kind === 'current'
      ? profile.usernameTakeBack
      : null;
  const counted = profile.handleChanges;
  const left = counted ? Math.max(0, counted.allowed - counted.used) : null;
  const words = [profile.role, profile.bio].filter(Boolean).join('. ');
  const close = () => open(null);
  return (
    <>
      <Columns>
        <Stack>
          {takeBack && (
            <Notice
              title="Choose a new username"
              body={`TipMe needs @${takeBack.handle} back by ${dateOf(takeBack.dueAt)}. A new one won’t use up any of your changes.`}
              action={{ label: 'Choose', onPress: () => open('username') }}
            />
          )}
          <Panel>
            <Me size={76} />
            {'avatarPath' in profile && (
              <View style={styles.acts}>
                <Button
                  label={shown ? 'Change photo' : 'Add a photo'}
                  kind="quiet"
                  small
                  onPress={() => open('photo')}
                />
                {shown && (
                  <Button
                    label="Remove photo"
                    kind="quiet"
                    small
                    busy={photo.busy}
                    onPress={async () => {
                      if (await photo.removePhoto())
                        say(
                          'Photo removed. Your page shows your first letter.',
                        );
                    }}
                  />
                )}
              </View>
            )}
            <Problem>{photo.error}</Problem>
          </Panel>
          <Panel style={styles.list}>
            <SetRow
              first
              title="Name and bio"
              now={words || 'Say what you do'}
              onPress={() => open('about')}
            />
            <SetRow
              title="Links"
              now={
                rows
                  .map((row) => SOCIAL_PLATFORMS[row.platform].label)
                  .join(', ') || 'None yet'
              }
              onPress={() => open('links')}
            />
            <SetRow
              title="Tip amounts"
              now={
                <Words
                  of={amounts.presetsMinor
                    .map((minor) => formatNaira(minor))
                    .join(', ')}
                />
              }
              onPress={() => open('amounts')}
            />
            <SetRow
              title="Username"
              now={
                takeBack
                  ? 'Choose a new one'
                  : profile.plan !== 'pro'
                    ? 'Changes come with Pro'
                    : left === null
                      ? `@${profile.handle}`
                      : left === 0
                        ? 'No changes left'
                        : changesLeft(left)
              }
              onPress={() => open('username')}
            />
            {studioOn ? (
              <SetRow
                title="Design"
                now="Style, cover and blocks"
                href="/dashboard/studio"
              />
            ) : (
              // The cover lives in Design my page; while that is off it has nowhere else.
              <SetRow
                title="Cover"
                now="The picture at the top of your page"
                onPress={() => setCover(true)}
              />
            )}
          </Panel>
          <Panel style={styles.list}>
            <SwitchRow
              on="sheet"
              first
              label="People can open my page"
              small={
                profile.suspended
                  ? 'TipMe has paused your page, so it can’t go live for now.'
                  : state.live
                    ? 'Your page is live.'
                    : 'It’s off. Nobody can see it or tip you.'
              }
              value={state.live}
              busy={state.busy}
              disabled={state.blocked}
              onChange={async (on) => {
                if (await state.toggle())
                  say(
                    on
                      ? 'Your page is live'
                      : 'Your page is off. Nobody can tip you until you turn it on.',
                  );
              }}
            />
            <Problem>{state.error}</Problem>
          </Panel>
        </Stack>
        <Preview />
      </Columns>
      <Fresh open={sheet === 'about'}>
        <About open={sheet === 'about'} onClose={close} />
      </Fresh>
      <Fresh open={sheet === 'links'}>
        <Links open={sheet === 'links'} onClose={close} />
      </Fresh>
      <Fresh open={sheet === 'amounts'}>
        <Amounts open={sheet === 'amounts'} onClose={close} />
      </Fresh>
      <Fresh open={sheet === 'username'}>
        <Username open={sheet === 'username'} onClose={close} />
      </Fresh>
      <Sheet
        open={sheet === 'photo'}
        title="Your photo"
        busy={photo.busy}
        onClose={close}
        testID="photo-sheet"
      >
        <ImagePicker
          kind="photo"
          hasImage={Boolean(profile.avatarPath)}
          tile={
            shown ? (
              <Avatar who={faceOf(profile)} size={104} />
            ) : (
              <PickerInitials name={profile.displayName} />
            )
          }
          limits="JPEG, PNG or WebP, up to 5 MB. TipMe removes hidden details, such as where it was taken."
          onSave={async (picture) => {
            const saved = await photo.save(picture);
            if (saved.ok) {
              say('Photo saved');
              close();
            }
            return saved;
          }}
          error={photo.error}
          disabled={photo.busy}
        />
      </Sheet>
      <Fresh open={cover}>
        <CoverSheet open={cover} onClose={() => setCover(false)} />
      </Fresh>
    </>
  );
}

const faceOf = (of: { displayName: string; avatarPath?: string | null }) => ({
  name: of.displayName,
  avatarPath: of.avatarPath ?? null,
});

/** Whose Settings these are. */
export function Me({ size }: { size: number }) {
  const t = useTheme();
  const { profile } = useRecipient();
  return (
    <View style={styles.me}>
      <Avatar who={faceOf(profile)} size={size} />
      <View style={styles.meWords}>
        <Txt kind="panel" color={t.sheetInk} style={styles.name}>
          {profile.displayName}
        </Txt>
        <Txt kind="small" color={t.sheetQuiet}>{`@${profile.handle}`}</Txt>
      </View>
    </View>
  );
}

/** What the page says now. Its style is Design my page's to show, so the real page is a tap away. */
function Preview() {
  const t = useTheme();
  const { profile } = useRecipient();
  const host = useSiteHost();
  const links = profile.socialsPublic
    ? shownLinks(editorFrom(profile).rows, profile.plan ?? 'free')
    : [];
  const amounts = profile.tipAmounts ?? STANDARD_TIP_AMOUNTS;
  return (
    <Panel title="What your page says">
      <View style={[styles.page, { backgroundColor: t.sheetTile }]}>
        {profile.cover ? (
          <CoverPicture cover={profile.cover} style={styles.cover} />
        ) : (
          <View style={[styles.cover, { backgroundColor: BRAND.moment }]} />
        )}
        <Avatar who={faceOf(profile)} size={84} />
        <Txt kind="sheet" color={t.sheetInk} style={styles.pageName}>
          {profile.displayName}
        </Txt>
        {profile.role && (
          <Txt weight={700} color={t.sheetInk} style={styles.pageLine}>
            {profile.role}
          </Txt>
        )}
        {profile.bioPublic && profile.bio && (
          <Txt color={t.sheetInk} style={styles.pageLine}>
            {profile.bio}
          </Txt>
        )}
        {links.length > 0 && (
          <Bits>
            {links.map((link) => (
              <Bit key={link.url} big={Boolean(link.featured)}>
                {SOCIAL_PLATFORMS[link.platform].label}
              </Bit>
            ))}
          </Bits>
        )}
        <Bits label="Tip amounts">
          {amounts.presetsMinor.map((minor) => (
            <Bit key={minor}>
              <Price minor={minor} />
            </Bit>
          ))}
        </Bits>
      </View>
      <TextButton
        label={`${host}/@${profile.handle}`}
        accessibilityLabel={`${host}/@${profile.handle}, opens your page`}
        color={t.sheetLink}
        href={`${WEB_ORIGIN}/@${profile.handle}`}
      />
    </Panel>
  );
}
const Bits = ({ label, children }: { label?: string; children: ReactNode }) => (
  <View accessibilityLabel={label} style={styles.bits}>
    {children}
  </View>
);
function Bit({
  big = false,
  children,
}: {
  big?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View
      style={[styles.bit, { backgroundColor: big ? BRAND.purple : t.sheet }]}
    >
      <Txt kind="small" weight={700} color={big ? BRAND.white : t.sheetInk}>
        {children}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  list: { paddingVertical: 8 },
  me: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  meWords: { flex: 1, minWidth: 0 },
  name: { fontSize: 19, lineHeight: 23 },
  page: {
    marginTop: 14,
    marginBottom: 6,
    paddingHorizontal: 18,
    paddingBottom: 20,
    borderRadius: 24,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  cover: { height: 110, marginHorizontal: -18, marginBottom: -38 },
  pageName: { marginTop: 10 },
  pageLine: { marginTop: 6 },
  bits: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  bit: {
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: RADIUS.full,
  },
});
