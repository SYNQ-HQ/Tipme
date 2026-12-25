'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { InputField, TextareaField } from '@tipme/ui';
import { usePhoto } from '@/app/dashboard/settings/sections/use-my-page';
import {
  ImagePicker,
  PickerInitials,
} from '@/components/image-picker/image-picker';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { Face } from '@/components/dashboard-redesign/settings-parts';
import type { HeartMood } from '@/components/dashboard-redesign/heart';
import { JoinCard } from '@/components/pub/join-card';
import {
  PubButton,
  pubButton,
  PubNote,
  PubSteps,
} from '@/components/pub/pub-parts';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { TemplateLinkCards } from '../studio/template-link-cards';
import { LIVE_FAILED, NAME_MISSING, useWelcome } from './use-welcome';

const STEPS = ['Your email', 'The code', 'Your username', 'About you'];
type Welcome = ReturnType<typeof useWelcome>;

/**
 * The welcome, redesigned (approved on the review board, 25 Dec 2026), behind the dashboard_redesign
 * switch: one form about them, then their page live, with its link and code. The saves, the retries,
 * the go-live request and what comes next are today's (useWelcome).
 */
export function RedesignWelcome() {
  const welcome = useWelcome();
  return welcome.step === 'done' ? (
    <Done welcome={welcome} />
  ) : (
    <About welcome={welcome} />
  );
}

function About({ welcome }: { welcome: Welcome }) {
  const {
    id,
    profile,
    name,
    setName,
    role,
    setRole,
    bio,
    setBio,
    busy,
    error,
    live,
    finish,
  } = welcome;
  const photo = usePhoto();
  const [more, setMore] = useState(bio !== '');
  const paused = profile.suspended && !live;
  const nameless = error === NAME_MISSING;
  const peek: HeartMood | null = paused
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
      <PubSteps label="Creating your page" steps={STEPS} current={3} />
      <h1 id={`${id}-title`}>Who are people tipping?</h1>
      <p className="pub-lede">
        A face and one line help people trust the page.
      </p>
      <div className="pub-photo">
        <ImagePicker
          kind="photo"
          hasImage={Boolean(profile.avatarPath)}
          tile={
            profile.avatarPath ? (
              <Face of={profile} size={76} />
            ) : (
              <PickerInitials name={name.trim() || profile.handle} />
            )
          }
          limits="JPEG, PNG or WebP, up to 5 MB."
          onSave={photo.save}
          error={photo.error}
          disabled={photo.busy || busy}
        />
      </div>
      <form
        className="pub-form"
        aria-labelledby={`${id}-title`}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void finish(!live);
        }}
      >
        <InputField
          id={`${id}-name`}
          label="Name"
          maxLength={60}
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={nameless ? error : undefined}
        />
        <InputField
          id={`${id}-role`}
          label="What you do"
          maxLength={60}
          placeholder="Barber in Uyo"
          value={role}
          onChange={(event) => setRole(event.target.value)}
        />
        {more ? (
          <TextareaField
            id={`${id}-bio`}
            label="A line about you"
            maxLength={280}
            rows={3}
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            hint={`${bio.length} of 280`}
          />
        ) : (
          <button
            type="button"
            className="pub-link pub-link--start"
            onClick={() => {
              setMore(true);
              requestAnimationFrame(() =>
                document.getElementById(`${id}-bio`)?.focus(),
              );
            }}
          >
            Add a line about you
          </button>
        )}
        {paused && (
          <PubNote tone="info" title="Your page can’t go live right now">
            TipMe has paused it. Your dashboard explains why.
          </PubNote>
        )}
        {error && !nameless && (
          <PubNote tone="bad">
            {error === LIVE_FAILED
              ? 'Your details are saved, but we couldn’t put your page online. Try again, or do it later in Settings.'
              : error}
          </PubNote>
        )}
        <PubButton kind="go" type="submit" busy={busy} disabled={paused}>
          {live
            ? busy
              ? 'Saving'
              : 'Save'
            : busy
              ? 'Putting your page online'
              : 'Put my page live'}
        </PubButton>
        {!live && (
          <div className="pub-links">
            <button
              type="button"
              disabled={busy}
              onClick={() => void finish(false)}
            >
              Not yet, keep it private
            </button>
          </div>
        )}
      </form>
    </JoinCard>
  );
}

function Done({ welcome }: { welcome: Welcome }) {
  const {
    id,
    profile,
    link,
    live,
    busy,
    error,
    heading,
    offer,
    tipsStartSoon,
    bankNext,
    actionsReady,
    goLive,
  } = welcome;
  const { share, shared } = useShareLink();
  const code = useMemo(
    () =>
      live
        ? paperCodeSvg(
            `${location.origin}/@${profile.handle}`,
            paperCode('plain', null),
          )
        : '',
    [live, profile.handle],
  );
  // Private, then put online from here: the heading says something new.
  useEffect(() => heading.current?.focus(), [heading, live]);
  return (
    <JoinCard inside={live ? 'glad' : undefined}>
      <div className="pub-live">
        <h1 id={`${id}-title`} ref={heading} tabIndex={-1}>
          {live ? 'Your page is live' : 'Your page is ready, but private'}
        </h1>
        <p className="pub-adr">{link}</p>
        {live ? (
          <>
            <span
              className="pub-qr"
              role="img"
              aria-label="QR code for your page"
              // Built here from the link alone (lib/qr-paper), never from text a person typed.
              dangerouslySetInnerHTML={{ __html: code }}
            />
            <p className="pub-lede">
              {tipsStartSoon === null
                ? ' '
                : tipsStartSoon
                  ? 'Tips start soon. You can share your link now.'
                  : 'Now send it to one person who already likes your work.'}
            </p>
          </>
        ) : (
          <p className="pub-lede">
            Only you can see it. Put it online when you like, here or in
            Settings.
          </p>
        )}
      </div>
      {!live && profile.suspended && (
        <PubNote tone="info" title="Your page can’t go live right now">
          TipMe has paused it. Your dashboard explains why.
        </PubNote>
      )}
      {!live && error && <PubNote tone="bad">{error}</PubNote>}
      <div className="pub-acts">
        {live ? (
          <PubButton kind="go" onClick={() => void share()}>
            <NavIcon name="share" />
            Share my link
          </PubButton>
        ) : (
          <PubButton
            kind="go"
            busy={busy}
            disabled={profile.suspended}
            onClick={() => void goLive()}
          >
            {busy ? 'Putting your page online' : 'Put my page online'}
          </PubButton>
        )}
        {/* Room for one button until it is known whether a bank comes next, so nothing jumps. */}
        {live && !actionsReady && (
          <span className="pub-hold" aria-hidden="true" />
        )}
        {live && bankNext && actionsReady && (
          <Link className={pubButton()} href={bankNext.action.href}>
            <NavIcon name="bank" />
            Add my bank account
          </Link>
        )}
        <Link className={pubButton()} href="/dashboard">
          Go to my dashboard
        </Link>
      </div>
      <p role="status" className="pub-hint pub-hint--middle">
        {shared}
      </p>
      {live && bankNext && actionsReady && (
        <p className="pub-hint pub-hint--middle">
          You need a bank account before you can withdraw.
        </p>
      )}
      {offer && (
        <section className="pub-looks">
          <h2 id={`${id}-looks`}>Pick a starting look</h2>
          <TemplateLinkCards
            plan={offer.plan}
            name={profile.displayName}
            labelledBy={`${id}-looks`}
          />
        </section>
      )}
    </JoinCard>
  );
}
