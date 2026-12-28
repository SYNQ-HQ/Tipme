'use client';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { MyStudio } from '@tipme/contracts';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { Button, Card, InputField, Slip, TextareaField } from '@tipme/ui';
import { useRecipient } from '@/components/account/recipient-context';
import { CoverSettings, type Layer } from '@/components/account/cover-settings';
import { Avatar } from '@/components/avatar';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ChangedElsewhere } from '@/components/dashboard/changed-elsewhere';
import { hasAvatar } from '@/lib/avatar-source';
import { formatNaira } from '@/lib/demo-amount';
import { apiFetch } from '@/lib/session-client';
import {
  ImagePicker,
  PickerInitials,
} from '@/components/image-picker/image-picker';
import { useSiteHost } from '@/lib/site-host';
import {
  offersPhoneFrame,
  studioCoverNote,
  studioCoverWaiting,
  studioEntry,
  type StudioCoverNote,
} from '../../studio/studio-editor-model';
import { PagePreview } from './page-preview';
import { YourLinks, linksDraftFrom } from './your-links';
import { SettingsChapter } from './section';
import { Money } from '@/components/money';
import {
  aboutFrom,
  changesLeft,
  useAbout,
  useHandleChange,
  usePageState,
  usePhoto,
  useTipAmounts,
  type AboutForm,
} from './use-my-page';

// My page (ScreenSettings): whether the page is live, its photo, handle, amounts and words.

export function PageState() {
  const { profile } = useRecipient();
  const host = useSiteHost();
  const { live, blocked, busy, error, toggle } = usePageState();
  return (
    <Card className="settings-section">
      <h3>Your page</h3>
      <p
        role="status"
        className={`page-state page-state--${profile.pageState}`}
      >
        {live ? 'Your page is live' : 'Your page is not live'}
      </p>
      <p className="tm-hint">
        {profile.suspended
          ? 'TipMe has paused your page, so visitors can’t see it and it can’t go live for now.'
          : live
            ? 'Anyone with your link or QR code can open it and tip you.'
            : 'Visitors see “This page isn’t available right now”, and nobody can tip you.'}
      </p>
      <p>
        <Link href={`/@${profile.handle}`}>
          {host}/@{profile.handle}
        </Link>
      </p>
      {error && (
        <Slip tone="error" title="Not changed">
          {error}
        </Slip>
      )}
      <Button
        variant={live ? 'secondary' : 'primary'}
        onClick={() => void toggle()}
        disabled={busy || blocked}
        aria-busy={busy}
      >
        {live ? 'Take my page offline' : 'Make my page live'}
      </Button>
    </Card>
  );
}

/**
 * The answer to `GET /v1/me/studio` (404 while the `page_studio` switch is off), or null until it
 * comes. `coverNote`: what Studio holds for the cover, not yet published (a new photo or a removal).
 */
type StudioAnswer = {
  status: number;
  access?: 'edit';
  coverNote?: StudioCoverNote;
} | null;

/**
 * Asked once for the whole My page: the Studio entry, the cover's phone frame and the cover card's
 * note about a cover waiting in Studio all follow it.
 */
function useStudioAnswer(): StudioAnswer {
  const { profile } = useRecipient();
  const [answer, setAnswer] = useState<StudioAnswer>(null);
  // The live cover's path or kind: a publish in Studio changes it, and the waiting cover is gone.
  const liveCover =
    profile.cover?.kind === 'photo'
      ? profile.cover.path
      : (profile.cover?.kind ?? null);
  useEffect(() => {
    let current = true;
    void apiFetch<MyStudio>('/v1/me/studio').then((result) => {
      if (current)
        setAnswer(
          result.ok
            ? {
                status: result.status,
                access: result.data.access,
                coverNote: studioCoverNote(result.data),
              }
            : { status: result.status },
        );
    });
    return () => {
      current = false;
    };
    // Asked again when the plan changes (Pro bought, or ended, while this page is open), and when
    // the live cover changes (a publish in Studio, an upload here).
  }, [profile.plan, liveCover]);
  return answer;
}

/**
 * Page Studio's way in (plan Task 9; styles plan Task 12). Shown only while the `page_studio`
 * switch is on: the Studio API answers 404 while it is off, and then nothing shows here. Every
 * page opens the editor (§5.4): Free saves and publishes the free styles.
 */
export function StudioEntry({ studio }: { studio: StudioAnswer }) {
  const entry = studio ? studioEntry(studio) : null;
  if (!entry) return null;
  return (
    <Card id="page-studio" className="settings-section">
      <h3>Page Studio</h3>
      <p className="tm-hint">
        Choose a style for your page and the order of your blocks. TipMe checks
        every change, so your page stays readable on every phone.
      </p>
      <Link className="tm-button tm-button--primary" href="/dashboard/studio">
        Design your page
      </Link>
    </Card>
  );
}

/** The page's photo (PR-013): resized to a square and stripped of location data by TipMe. */
export function PhotoSettings() {
  const { profile } = useRecipient();
  const { busy, error, done, save, removePhoto } = usePhoto();
  // An API older than PR-013 has no photos: say nothing rather than show a form that fails.
  if (!('avatarPath' in profile)) return null;
  const photo = profile.avatarPath ?? null;
  const shown = hasAvatar(photo);
  return (
    <Card id="photo" className="settings-section">
      <h3>Your photo</h3>
      <p className="tm-hint">
        Optional.{' '}
        {shown
          ? 'It shows on your page and dashboard.'
          : 'Until you add one, your page shows your initials.'}
      </p>
      <ImagePicker
        kind="photo"
        hasImage={Boolean(photo)}
        tile={
          shown ? (
            <Avatar src={photo} name={profile.displayName} size={104} />
          ) : (
            <PickerInitials name={profile.displayName} />
          )
        }
        limits="JPEG, PNG or WebP, up to 5 MB. TipMe crops it to a square and removes hidden details such as where it was taken."
        onSave={save}
        remove={{ label: 'Remove photo', onRemove: () => void removePhoto() }}
        status={done}
        error={error}
        disabled={busy}
      />
    </Card>
  );
}

/**
 * Free pages keep the handle they claimed; Pro pages get a counted number of changes, and at the
 * end the form gives way to how to reach the team. The server decides all of this.
 */
export function HandleChange() {
  const id = useId();
  const host = useSiteHost();
  const {
    profile,
    previous,
    left,
    takeBack,
    freeChange,
    special,
    handle,
    type,
    confirming,
    closeConfirm,
    error,
    saved,
    savedMessage,
    heading,
    busy,
    wanted,
    review,
    save,
  } = useHandleChange(id);

  const oldHandles = previous.length > 0 && (
    <p className="tm-hint">
      Old usernames that lead here:{' '}
      {previous.map((old) => `@${old}`).join(', ')}
    </p>
  );
  const savedNotice = saved && (
    <p
      key={profile.handle}
      ref={savedMessage}
      role="status"
      tabIndex={-1}
      className="tm-hint handle-saved"
    >
      Saved. Your page is now at {host}/@{profile.handle}.
    </p>
  );

  if (!special && profile.plan !== 'pro')
    return (
      <Card id="handle" className="settings-section settings-handle-row">
        <h3 ref={heading} tabIndex={-1} className="sr-only">
          Your username
        </h3>
        <div>
          <p className="settings-handle-row__name">
            Username: @{profile.handle}
          </p>
          {/* A Free page lands here right after choosing during a take-back. */}
          {savedNotice}
          <p className="tm-hint" role={error ? 'alert' : undefined}>
            Username changes are part of TipMe Pro.
          </p>
          {oldHandles}
        </div>
        <a href="#plan">See Pro</a>
      </Card>
    );

  if (!special && left === 0)
    return (
      <Card id="handle" className="settings-section">
        <h3 ref={heading} tabIndex={-1}>
          Your username
        </h3>
        {savedNotice}
        <p role={error ? 'alert' : undefined}>
          You’ve used all your username changes.{' '}
          <a href="mailto:support@usetipme.xyz">Contact the TipMe team</a> to
          change it again.
        </p>
        {oldHandles}
      </Card>
    );

  return (
    <Card id="handle" className="settings-section">
      <h3>{takeBack ? 'Choose a new username' : 'Your username'}</h3>
      {takeBack ? (
        <p className="tm-hint">
          TipMe needs @{takeBack.handle} back. Choosing a new username won’t use
          up any of your username changes.
        </p>
      ) : freeChange ? (
        <p className="tm-hint">
          This change is free and won’t use up any of your username changes.
        </p>
      ) : (
        <p className="tm-hint">
          {left !== null && <strong>{changesLeft(left)}. </strong>}
          Switching back to an old username counts as a change. Your old links
          and printed QR codes keep working: they lead to your new username, and
          nobody else can take them.
        </p>
      )}
      <form
        className="settings-form"
        onSubmit={(event) => void review(event)}
        noValidate
      >
        <InputField
          id={`${id}-handle`}
          label="Username"
          maxLength={31}
          autoComplete="off"
          spellCheck={false}
          value={handle}
          onChange={(e) => type(e.target.value)}
          error={error || undefined}
        />
        {oldHandles}
        {savedNotice}
        {/* Stays enabled while checking: a disabled button would drop keyboard focus. */}
        <Button
          type="submit"
          disabled={wanted === profile.handle}
          aria-busy={busy}
        >
          {takeBack ? 'Choose this username' : 'Change username'}
        </Button>
      </form>
      {confirming && (
        <ConfirmDialog
          title={
            takeBack
              ? `Make @${confirming} your new username?`
              : `Change your username to @${confirming}?`
          }
          confirm="Yes, change it"
          busy={busy}
          onConfirm={() => void save(confirming)}
          onCancel={closeConfirm}
        >
          {takeBack ? (
            <p>
              Your page will be at {host}/@{confirming}. Links and QR codes with
              @{takeBack.handle} will stop working now. This won’t use up any of
              your username changes.
            </p>
          ) : (
            <>
              <p>
                Your page moves to {host}/@{confirming}. Old links and printed
                QR codes keep working.
              </p>
              {freeChange ? (
                <p>
                  This change is free and won’t use up any of your username
                  changes.
                </p>
              ) : (
                left !== null && (
                  <p>You’ll have {changesLeft(left - 1)} after this.</p>
                )
              )}
            </>
          )}
        </ConfirmDialog>
      )}
    </Card>
  );
}

/**
 * Free pages show the standard amounts; Pro pages choose their own (PR-012), and which one their
 * page starts on ("Make it yours"), saved together by one button.
 */
export function TipAmountsSettings() {
  const id = useId();
  const {
    amounts,
    pro,
    presets,
    minimum,
    start,
    offered,
    live,
    error,
    saved,
    busy,
    typePreset,
    typeMinimum,
    chooseStart,
    save,
  } = useTipAmounts();
  if (!pro)
    return (
      <Card id="tip-amounts" className="settings-section">
        <h3>Tip amounts</h3>
        <p className="tm-hint">
          Your page offers{' '}
          {amounts.presetsMinor.map((minor, i) => (
            <span key={minor}>
              {i > 0 && ', '}
              <Money minor={minor} />
            </span>
          ))}
          , and supporters can tip any amount from{' '}
          <Money minor={amounts.minMinor} />. Choosing your own amounts and
          minimum is part of TipMe Pro.
        </p>
        <p className="tm-hint">
          Pro pages choose which amount the page starts on.
        </p>
      </Card>
    );
  return (
    <Card id="tip-amounts" className="settings-section">
      <h3>Tip amounts (Pro)</h3>
      <p className="tm-hint">
        Choose the amounts on your page and the smallest tip you accept.
        Supporters can still type their own amount, from your minimum up.
      </p>
      {live.changedElsewhere && (
        <ChangedElsewhere onShowLatest={live.showLatest} />
      )}
      <form className="settings-form" onSubmit={save} noValidate>
        <fieldset className="tip-amount-fields">
          <legend>Amounts on your page (NGN)</legend>
          {presets.map((value, index) => (
            <InputField
              key={index}
              id={`${id}-preset-${index}`}
              className="money"
              label={`Amount ${index + 1}${index === 0 ? '' : ' (optional)'}`}
              inputMode="numeric"
              autoComplete="off"
              value={value}
              {...(index === 0 && error?.field === 'presets'
                ? { error: error.text }
                : {})}
              onChange={(e) => typePreset(index, e.target.value)}
            />
          ))}
        </fieldset>
        <InputField
          id={`${id}-minimum`}
          className="money"
          label="Smallest tip (NGN)"
          inputMode="numeric"
          autoComplete="off"
          hint={`At least ${formatNaira(CURRENT_FEE_POLICY.minTipMinor)}.`}
          value={minimum}
          onChange={(e) => typeMinimum(e.target.value)}
          {...(error?.field === 'minimum' ? { error: error.text } : {})}
        />
        <fieldset
          className="tip-start"
          {...(error?.field === 'start'
            ? { 'aria-describedby': `${id}-start-error` }
            : {})}
        >
          <legend>Your page starts on</legend>
          {[...offered, null].map((minor) => {
            const checked =
              minor ===
              (start !== null && offered.includes(start) ? start : null);
            return (
              <label
                key={minor ?? 'automatic'}
                className="tip-start__option"
                htmlFor={`${id}-start-${minor ?? 'automatic'}`}
              >
                <input
                  id={`${id}-start-${minor ?? 'automatic'}`}
                  type="radio"
                  name={`${id}-start`}
                  checked={checked}
                  onChange={() => chooseStart(minor)}
                />
                <span className="tip-start__amount">
                  {minor === null ? (
                    <>
                      Closest to <Money minor={200_000} /> (automatic)
                    </>
                  ) : (
                    <Money minor={minor} />
                  )}
                </span>
                {/* The checked radio already says so to a screen reader; this is for the eye. */}
                {checked && (
                  <span className="tip-start__here" aria-hidden="true">
                    Starts here
                  </span>
                )}
              </label>
            );
          })}
          {error?.field === 'start' && (
            <p id={`${id}-start-error`} className="tm-field-error">
              {error.text}
            </p>
          )}
        </fieldset>
        {saved && (
          <p role="status" className="tm-hint">
            Saved. Your page now shows these amounts.
          </p>
        )}
        <Button type="submit" disabled={busy} aria-busy={busy}>
          Save tip amounts
        </Button>
      </form>
    </Card>
  );
}

/** The form's state lives with the My page section, which shows it in the preview as it is typed. */
export function AboutYou({
  form,
  setForm,
}: {
  form: AboutForm;
  setForm: Dispatch<SetStateAction<AboutForm>>;
}) {
  const id = useId();
  const { profile } = useRecipient();
  const { live, errors, saved, busy, set, save } = useAbout(form, setForm);

  const check = (key: 'bioPublic' | 'phonePublic', label: string) => (
    <label className="tip-remember" htmlFor={`${id}-${key}`}>
      <input
        id={`${id}-${key}`}
        type="checkbox"
        checked={form[key]}
        onChange={(event) => set(key)(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );

  return (
    <Card className="settings-section">
      <h3>About you</h3>
      <p className="tm-hint">
        Everything here is optional. You decide what supporters see.
      </p>
      {live.changedElsewhere && (
        <ChangedElsewhere onShowLatest={live.showLatest} />
      )}
      <form className="settings-form" onSubmit={save} noValidate>
        <InputField
          id={`${id}-name`}
          label="Display name"
          maxLength={60}
          value={form.displayName}
          hint={`${form.displayName.length} of 60`}
          onChange={(e) => set('displayName')(e.target.value)}
          error={errors.displayName}
        />
        <InputField
          id={`${id}-role`}
          label="What you do"
          maxLength={60}
          placeholder="Barista at Bean There"
          value={form.role}
          hint={`${form.role.length} of 60`}
          onChange={(e) => set('role')(e.target.value)}
          error={errors.role}
        />
        <TextareaField
          id={`${id}-bio`}
          label="Bio"
          maxLength={280}
          value={form.bio}
          onChange={(e) => set('bio')(e.target.value)}
          hint={`${form.bio.length}/280 characters.`}
          error={errors.bio}
        />
        {check('bioPublic', 'Show my bio on my page')}
        {profile.phone && (
          <>
            <p className="tm-hint">Your phone number: {profile.phone}</p>
            {check('phonePublic', 'Show my phone number on my page')}
          </>
        )}
        {errors.form && (
          <Slip tone="error" title="Not saved">
            {errors.form}
          </Slip>
        )}
        <Button type="submit" disabled={busy} aria-busy={busy}>
          Save changes
        </Button>
        <p role="status" className="settings-saved">
          {saved ? 'Saved' : ''}
        </p>
      </form>
    </Card>
  );
}

/**
 * My page (ScreenSettings): the editor beside a live preview. The preview reads the About form and
 * the cover being looked at, so it follows every edit before anything is saved.
 */
export function MyPageSection() {
  const { profile } = useRecipient();
  const [about, setAbout] = useState(() => aboutFrom(profile));
  const [links, setLinks] = useState(() => linksDraftFrom(profile));
  const [cover, setCover] = useState<Layer | null>(null);
  const studio = useStudioAnswer();
  return (
    <SettingsChapter id="page" className="settings-chapter--editor">
      <div className="settings-editor">
        <PageState />
        <StudioEntry studio={studio} />
        <PhotoSettings />
        <AboutYou form={about} setForm={setAbout} />
        <YourLinks draft={links} setDraft={setLinks} />
        <HandleChange />
        <TipAmountsSettings />
        <CoverSettings
          onPreview={setCover}
          phoneFrame={offersPhoneFrame(studio)}
          studioCoverWaiting={studioCoverWaiting(studio)}
        />
      </div>
      <PagePreview
        profile={profile}
        about={about}
        links={links}
        cover={cover}
      />
    </SettingsChapter>
  );
}
