import { useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { usePhoto } from '@/app/dashboard/settings/sections/use-my-page';
import {
  templateCards,
  templateHref,
} from '@/app/dashboard/studio/template-model';
import {
  LIVE_FAILED,
  NAME_MISSING,
  useWelcome,
} from '@/app/dashboard/welcome/use-welcome';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import {
  ImagePicker,
  PickerInitials,
} from '@/components/image-picker/image-picker';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { Avatar } from '~/ui/avatar';
import { Field, type InputHandle } from '~/ui/field';
import { Tag } from '~/ui/parts';
import { Button, Press, TextButton } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import {
  JoinActs,
  JoinCard,
  JoinHint,
  JoinLede,
  JoinLinks,
  JoinNote,
  JoinSteps,
  JoinTitle,
} from './join';
import { leaveTo } from './leave';

const STEPS = ['Your email', 'The code', 'Your username', 'About you'];
type WelcomeState = ReturnType<typeof useWelcome>;

/** Straight after the username: one form about them, then their page live, with its link and code. */
export function Welcome() {
  const welcome = useWelcome();
  return welcome.step === 'done' ? (
    <Done welcome={welcome} />
  ) : (
    <About welcome={welcome} />
  );
}

const Paused = () => (
  <JoinNote tone="info" title="Your page can’t go live right now">
    TipMe has paused it. Your dashboard explains why.
  </JoinNote>
);

function About({ welcome }: { welcome: WelcomeState }) {
  const t = useTheme();
  const { profile, name, role, bio, busy, error, live, finish } = welcome;
  const photo = usePhoto();
  const [more, setMore] = useState(bio !== '');
  // Asked for here, before the hook would look for the field on a web page.
  const [unnamed, setUnnamed] = useState(false);
  const nameField = useRef<InputHandle>(null);
  const nameless = unnamed || error === NAME_MISSING;
  const paused = profile.suspended && !live;
  const send = () => {
    if (busy) return;
    if (!live && !name.trim()) {
      setUnnamed(true);
      nameField.current?.focus();
      return;
    }
    void finish(!live);
  };
  const peek = paused
    ? null
    : busy
      ? 'busy'
      : nameless
        ? 'wonder'
        : error
          ? 'oops'
          : 'glad';
  return (
    <JoinCard peek={peek}>
      <JoinSteps label="Creating your page" steps={STEPS} current={3} />
      <JoinTitle>Who are people tipping?</JoinTitle>
      <JoinLede>A face and one line help people trust the page.</JoinLede>
      <ImagePicker
        kind="photo"
        hasImage={Boolean(profile.avatarPath)}
        tile={
          profile.avatarPath ? (
            <Avatar
              who={{
                name: profile.displayName,
                avatarPath: profile.avatarPath,
              }}
              size={76}
            />
          ) : (
            <PickerInitials name={name.trim() || profile.handle} />
          )
        }
        limits="JPEG, PNG or WebP, up to 5 MB."
        onSave={photo.save}
        error={photo.error}
        disabled={photo.busy || busy}
      />
      <Field
        ref={nameField}
        label="Name"
        maxLength={60}
        textContentType="name"
        autoComplete="name"
        value={name}
        onChangeText={(value) => {
          welcome.setName(value);
          setUnnamed(false);
        }}
        problem={nameless ? NAME_MISSING : null}
      />
      <Field
        label="What you do"
        maxLength={60}
        placeholder="Barber in Uyo"
        value={role}
        onChangeText={welcome.setRole}
      />
      {more ? (
        <Field
          label="A line about you"
          maxLength={280}
          multiline
          // Opened by the person, so they are about to type in it.
          autoFocus={bio === ''}
          value={bio}
          onChangeText={welcome.setBio}
          hint={`${bio.length} of 280`}
        />
      ) : (
        <TextButton
          label="Add a line about you"
          color={t.sheetInk}
          onPress={() => setMore(true)}
        />
      )}
      {paused && <Paused />}
      {error !== '' && error !== NAME_MISSING && (
        <JoinNote tone="bad">
          {error === LIVE_FAILED
            ? 'Your details are saved, but we couldn’t put your page online. Try again, or do it later in Settings.'
            : error}
        </JoinNote>
      )}
      <JoinActs>
        <Button
          label={
            live
              ? busy
                ? 'Saving'
                : 'Save'
              : busy
                ? 'Putting your page online'
                : 'Put my page live'
          }
          kind="purple"
          full
          busy={busy}
          disabled={paused}
          onPress={send}
        />
      </JoinActs>
      {!live && (
        <JoinLinks>
          <TextButton
            label="Not yet, keep it private"
            color={t.sheetInk}
            onPress={() => busy || void finish(false)}
          />
        </JoinLinks>
      )}
    </JoinCard>
  );
}

function Done({ welcome }: { welcome: WelcomeState }) {
  const t = useTheme();
  const router = useRouter();
  const { profile, live, busy, error, tipsStartSoon, bankNext } = welcome;
  const { share } = useShareLink();
  const code = useMemo(
    () =>
      paperCodeSvg(
        `${location.origin}/@${profile.handle}`,
        paperCode('plain', null),
      ),
    [profile.handle],
  );
  const bank = live && welcome.actionsReady ? bankNext : null;
  return (
    <JoinCard {...(live ? { inside: 'glad' } : {})}>
      <JoinTitle center>
        {live ? 'Your page is live' : 'Your page is ready, but private'}
      </JoinTitle>
      <Txt
        weight={700}
        color={t.sheetInk}
        center
        style={styles.link}
        selectable
      >
        {welcome.link}
      </Txt>
      {live && (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel="QR code for your page"
          style={styles.code}
        >
          <SvgXml xml={code} width="100%" height="100%" />
        </View>
      )}
      <JoinLede center>
        {!live
          ? 'Only you can see it. Put it online when you like, here or in Settings.'
          : tipsStartSoon === null
            ? ' '
            : tipsStartSoon
              ? 'Tips start soon. You can share your link now.'
              : 'Now send it to one person who already likes your work.'}
      </JoinLede>
      {!live && profile.suspended && <Paused />}
      {!live && error !== '' && <JoinNote tone="bad">{error}</JoinNote>}
      <JoinActs>
        {live ? (
          <Button
            label="Share my link"
            icon="share"
            kind="purple"
            full
            onPress={() => void share()}
          />
        ) : (
          <Button
            label={busy ? 'Putting your page online' : 'Put my page online'}
            kind="purple"
            full
            busy={busy}
            disabled={profile.suspended}
            onPress={() => void welcome.goLive()}
          />
        )}
        {/* Room for one button until it is known whether a bank comes next, so nothing jumps. */}
        {live && !welcome.actionsReady && <View style={styles.hold} />}
        {bank && (
          <Button
            label="Add my bank account"
            icon="bank"
            kind="quiet"
            full
            href={bank.action.href}
          />
        )}
        <Button
          label="Go to my dashboard"
          kind="quiet"
          full
          onPress={() => leaveTo(router, '/dashboard')}
        />
        {bank && (
          <JoinHint>You need a bank account before you can withdraw.</JoinHint>
        )}
      </JoinActs>
      {welcome.offer && <Looks plan={welcome.offer.plan} />}
    </JoinCard>
  );
}

/** "Pick a starting look": each opens the page's designer with that look put on. */
function Looks({ plan }: { plan: 'free' | 'pro' }) {
  const t = useTheme();
  return (
    <View style={styles.looks}>
      <Txt kind="card" color={t.sheetInk} accessibilityRole="header">
        Pick a starting look
      </Txt>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.strip}
        contentContainerStyle={styles.cards}
      >
        {templateCards().map((look) => (
          <Press
            key={look.id}
            href={templateHref(look.id)}
            accessibilityLabel={`${look.name}. ${look.description}${plan === 'pro' ? '' : '. Pro'}`}
            style={[styles.look, { backgroundColor: t.sheetTile }]}
          >
            <Txt kind="strong" color={t.sheetInk}>
              {look.name}
            </Txt>
            <Txt kind="tiny" color={t.sheetQuiet}>
              {look.description}
            </Txt>
            {plan !== 'pro' && (
              <Tag tone="wait" on="sheet">
                Pro
              </Tag>
            )}
          </Press>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  link: { marginTop: 6 },
  // White under the code in every look, so a camera can read it.
  code: {
    width: 220,
    maxWidth: '70%',
    aspectRatio: 1,
    alignSelf: 'center',
    marginTop: 18,
    marginBottom: 4,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: BRAND.white,
  },
  hold: { minHeight: 56 },
  looks: { marginTop: 20, gap: 8 },
  strip: { marginHorizontal: -24, flexGrow: 0 },
  cards: { gap: 8, paddingHorizontal: 24 },
  look: { width: 168, padding: 14, gap: 4, borderRadius: 20 },
});
