import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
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
import { ImagePicker } from '@/components/image-picker/image-picker';
import { followHref } from '~/native/links';
import { Flow, type FlowPage } from '~/shell/flow';
import { Avatar } from '~/ui/avatar';
import { ListField, ListRow, Section } from '~/ui/list';
import { Slip, Tag } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Said, StepBars } from './pieces';

type WelcomeState = ReturnType<typeof useWelcome>;

/** Straight after the username: a name and a face, then the page is live, then a look for it. */
export function Welcome() {
  const router = useRouter();
  const welcome = useWelcome();
  const [looking, setLooking] = useState(false);
  const { live } = welcome;
  const done = welcome.step === 'done';
  const home = () => router.dismissTo('/dashboard' as never);
  const arrived = useEffectEvent(() => {
    if (live) buzz.done();
    // Kept private: Home says so, and has the button that puts it online.
    else home();
  });
  useEffect(() => {
    if (done) arrived();
  }, [done]);

  const pages: FlowPage[] =
    done && live
      ? [
          {
            key: 'live',
            body: (
              <Live
                welcome={welcome}
                onLook={welcome.offer ? () => setLooking(true) : null}
                onHome={home}
              />
            ),
          },
        ]
      : [
          {
            key: 'who',
            title: 'Your name and photo',
            middle: <StepBars at={3} of={3} />,
            held: welcome.busy,
            body: <Who welcome={welcome} />,
          },
        ];
  if (done && live && looking && welcome.offer)
    pages.push({
      key: 'look',
      title: 'Pick a starting look',
      body: <Looks plan={welcome.offer.plan} onSkip={home} />,
    });
  return <Flow pages={pages} onBack={() => setLooking(false)} />;
}

function Who({ welcome }: { welcome: WelcomeState }) {
  const { profile, name, role, busy, error, live, finish } = welcome;
  const photo = usePhoto();
  // Asked for here, before the hook would look for the field on a web page.
  const [unnamed, setUnnamed] = useState(false);
  const paused = profile.suspended && !live;
  const send = () => {
    if (busy) return;
    if (!live && !name.trim()) return setUnnamed(true);
    void finish(!live);
  };
  const wrong =
    unnamed || error === NAME_MISSING
      ? NAME_MISSING
      : error === LIVE_FAILED
        ? 'Your details are saved, but we couldn’t put your page online. Try again, or do it later in Settings.'
        : error;
  return (
    <Screen
      testID="welcome"
      foot={
        <>
          <Button
            label={live ? 'Save' : 'Make page live'}
            kind="purple"
            full
            busy={busy}
            disabled={paused}
            onPress={send}
          />
          {!live && (
            <Button
              label="Keep it private for now"
              kind="plain"
              full
              onPress={() => busy || void finish(false)}
            />
          )}
        </>
      }
    >
      <ImagePicker
        kind="photo"
        badge
        hasImage={Boolean(profile.avatarPath)}
        tile={
          <Avatar
            who={{
              name: name.trim() || profile.handle,
              avatarPath: profile.avatarPath ?? null,
            }}
            size={104}
          />
        }
        limits="JPEG, PNG or WebP, up to 5 MB."
        onSave={photo.save}
        error={photo.error}
        disabled={photo.busy || busy}
      />
      {paused && (
        <Slip title="Your page can’t go live right now">
          TipMe has paused it. Home explains why.
        </Slip>
      )}
      <Section foot={wrong} bad>
        <ListField
          label="Name"
          maxLength={60}
          textContentType="name"
          autoComplete="name"
          value={name}
          onChangeText={(value) => {
            welcome.setName(value);
            setUnnamed(false);
          }}
        />
        <ListField
          label="What you do"
          maxLength={60}
          placeholder="Barber in Uyo"
          value={role}
          onChangeText={welcome.setRole}
        />
      </Section>
    </Screen>
  );
}

function Live({
  welcome,
  onLook,
  onHome,
}: {
  welcome: WelcomeState;
  /** Null where there are no looks to pick from. */
  onLook: (() => void) | null;
  onHome: () => void;
}) {
  const t = useTheme();
  const { share } = useShareLink();
  const soon = welcome.tipsStartSoon;
  return (
    <Said
      heart="glad"
      title="Your page is live"
      testID="welcome"
      foot={
        <>
          <Button
            label="Share link"
            kind="purple"
            full
            onPress={() => void share()}
          />
          <Button
            label={onLook ? 'Pick a look' : 'Go to Home'}
            kind="plain"
            full
            onPress={onLook ?? onHome}
          />
        </>
      }
    >
      <Txt color={t.cardQuiet} center style={{ maxWidth: 300 }}>
        {soon === null
          ? ' '
          : soon
            ? 'Tips start soon. You can share your link now.'
            : 'Send it to one person who already likes your work.'}
      </Txt>
      <Txt color={t.cardQuiet} center selectable style={{ marginTop: 6 }}>
        {welcome.link}
      </Txt>
    </Said>
  );
}

/** Each opens the page's designer with that look put on. */
function Looks({ plan, onSkip }: { plan: 'free' | 'pro'; onSkip: () => void }) {
  const router = useRouter();
  return (
    <Screen
      lead="You can change it any time."
      foot={<Button label="Skip" kind="plain" full onPress={onSkip} />}
    >
      <Section>
        {templateCards().map((look) => (
          <ListRow
            key={look.id}
            title={look.name}
            small={look.description}
            end={plan === 'pro' ? undefined : <Tag tone="wait">Pro</Tag>}
            chev
            onPress={() => {
              onSkip();
              followHref(router, templateHref(look.id));
            }}
          />
        ))}
      </Section>
    </Screen>
  );
}
