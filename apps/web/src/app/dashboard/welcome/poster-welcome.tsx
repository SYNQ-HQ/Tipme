'use client';
import Link from 'next/link';
import { InputField, Slip, TextareaField } from '@tipme/ui';
import { STANDARD_TIP_PRESETS_MINOR } from '@tipme/domain';
import { ClaimMoment } from '@/components/account/claim-moment';
import {
  AccountStage,
  CheckIcon,
  GoButton,
} from '@/components/account-poster/account-poster';
import { Money } from '@/components/money';
import { useDarkReadyPage } from '../dark-ready';
import { TemplateLinkCards } from '../studio/template-link-cards';
import { TEMPLATE_UI } from '../studio/template-model';
import { welcomeLiveLede } from '@/lib/welcome-bank-next';
import { initialsFor, useWelcome } from './use-welcome';

/** Today's refusal of an empty name: on the board it sits under the name field (A7.4). */
const NAME_REFUSED = 'Add the name people know you by.';

/**
 * The page as supporters will meet it, in a phone frame (board question 12), following this
 * screen's fields only; nothing is saved until the step's own save.
 */
function PhonePreview({
  handle,
  name,
  role,
  bio,
  host,
}: {
  handle: string;
  name: string;
  role: string;
  bio: string;
  host: string;
}) {
  return (
    <aside className="acx-pv" aria-label="Preview of your page">
      <div className="acx-phone">
        <div className="acx-phone__scr">
          <div className="acx-phone__cov" aria-hidden="true" />
          <div className="acx-phone__bd">
            <span className="acx-phone__av" aria-hidden="true">
              {initialsFor(name || handle)}
            </span>
            <h2>{name || handle}</h2>
            <p className="acx-phone__hd">
              {host ? `${host}/@${handle}` : `@${handle}`}
            </p>
            {role && <p className="acx-phone__ro">{role}</p>}
            {bio && <p className="acx-phone__bio">{bio}</p>}
            <div className="acx-phone__ams" aria-hidden="true">
              {STANDARD_TIP_PRESETS_MINOR.map((amount) => (
                <span key={String(amount)}>
                  <Money minor={Number(amount)} />
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className="acx-pvl">
        What supporters see. Nothing is saved until you continue.
      </p>
    </aside>
  );
}

/**
 * The poster welcome (account entry board A6 and A7) behind the dashboard_poster switch: the hello
 * and done on the purple poster, the three steps beside the live page in a phone frame. The steps
 * are today's (useWelcome): the same claim-moment marker, saves, retries, go-live request, copy and
 * focus moves. The claim moment is today's ClaimMoment (it plays once, after the server confirmed
 * the claim), drawn in the poster style by account-poster.css.
 */
export function PosterWelcome() {
  useDarkReadyPage();
  const {
    id,
    host,
    profile,
    step,
    name,
    setName,
    role,
    setRole,
    bio,
    setBio,
    busy,
    error,
    copied,
    heading,
    offer,
    skipped,
    setSkipped,
    dashboardLink,
    moment,
    endMoment,
    go,
    saveAbout,
    saveBio,
    goLive,
    link,
    copyLink,
    firstName,
    position,
    live,
    tipsStartSoon,
    bankNext,
    actionsReady,
  } = useWelcome();

  const actions = (
    back: () => void,
    skip: () => void,
    skipLabel: string,
    main: {
      label: string;
      busyLabel: string;
      type: 'submit' | 'button';
      onClick?: () => void;
      disabled?: boolean;
    },
  ) => (
    <div className="acx-wact">
      <button type="button" className="acx-pill acx-pill--line" onClick={back}>
        Back
      </button>
      <button type="button" className="acx-pill acx-pill--line" onClick={skip}>
        {skipLabel}
      </button>
      <GoButton
        type={main.type}
        busy={busy}
        disabled={main.disabled}
        arrow
        onClick={main.onClick}
      >
        {busy ? main.busyLabel : main.label}
      </GoButton>
    </div>
  );
  const alert = (text: string) =>
    text ? (
      <p className="tm-field-error" role="alert">
        {text}
      </p>
    ) : null;

  if (step === 'hello')
    return (
      <div
        className="acx acx--entry acx--in"
        data-account-poster="welcome-hello"
      >
        {moment && (
          <ClaimMoment handle={profile.handle} host={host} onDone={endMoment} />
        )}
        <div className="acx-w" inert={moment}>
          <AccountStage
            poster={{
              chip: 'You’re in',
              title: 'Welcome to TipMe.',
              highlight: 'TipMe.',
              titleId: `${id}-title`,
              titleRef: heading,
              lede: (
                <>
                  <strong>@{profile.handle}</strong> is yours now. Let’s make
                  your page feel like you. It takes about a minute, and you can
                  skip anything.
                </>
              ),
            }}
          >
            <ol className="acx-plan">
              <li className="is-done">
                <i>
                  <CheckIcon />
                </i>
                Claim your username
                <span className="sr-only"> (done)</span>
              </li>
              <li>
                <i>2</i>Tell people your name and what you do
              </li>
              <li>
                <i>3</i>Add a line about you
              </li>
              <li>
                <i>4</i>Put your page online and share it
              </li>
            </ol>
            <GoButton type="button" arrow onClick={() => go('about')}>
              Let’s set up your page
            </GoButton>
            <Link className="acx-later" href="/dashboard">
              I’ll do this later
            </Link>
          </AccountStage>
        </div>
      </div>
    );

  if (step === 'done') {
    const title = live
      ? `You’re all set${firstName ? `, ${firstName}` : ''}.`
      : `You’re set up${firstName ? `, ${firstName}` : ''}.`;
    return (
      <div
        className="acx acx--entry acx--in"
        data-account-poster="welcome-done"
      >
        <div className="acx-w">
          <AccountStage
            poster={{
              chip: 'Welcome',
              // The entry board's tick (a lighter stroke than the link pages' `done`).
              pre: (
                <span className="acx-done" aria-hidden="true">
                  <CheckIcon />
                </span>
              ),
              title,
              // The one highlighted word: their name, as on the board; with no name, the last word.
              highlight: title.split(' ').at(-1),
              titleId: `${id}-title`,
              titleRef: heading,
              sticker: false,
              lede: live
                ? welcomeLiveLede(tipsStartSoon)
                : 'Your page is ready but not online yet. You can put it online from Settings whenever you like.',
            }}
          >
            <div className="acx-share">
              <p>Your link</p>
              <p className="acx-share__link">{link}</p>
            </div>
            <div className="acx-btns">
              <button
                type="button"
                className="acx-pill acx-pill--line"
                onClick={() => void copyLink()}
              >
                Copy link
              </button>
              <Link className="acx-pill acx-pill--line" href="/dashboard/qr">
                Get my QR code
              </Link>
              <Link
                className="acx-pill acx-pill--line"
                href={`/@${profile.handle}`}
              >
                See my page
              </Link>
            </div>
            <p role="status" className="acx-ok acx-ok--copy">
              {copied}
            </p>
            {!actionsReady ? (
              <div className="welcome-hold" aria-hidden="true" />
            ) : bankNext ? (
              <>
                <p className="acx-next">{bankNext.line}</p>
                <Link
                  ref={dashboardLink}
                  className="acx-go"
                  href={bankNext.action.href}
                >
                  {bankNext.action.label}
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path
                      d="M5 12h14M13 6l6 6-6 6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </Link>
                <Link className="acx-pill acx-pill--line" href="/dashboard">
                  Go to my dashboard
                </Link>
              </>
            ) : (
              <Link ref={dashboardLink} className="acx-go" href="/dashboard">
                Go to my dashboard
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path
                    d="M5 12h14M13 6l6 6-6 6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </Link>
            )}
          </AccountStage>
          {/* Below the share card, so its arrival never moves what is already on screen. */}
          {offer && !skipped && (
            <section className="acx-tpl" aria-labelledby={`${id}-templates`}>
              <h2 id={`${id}-templates`}>{TEMPLATE_UI.setupHeading}</h2>
              {/* Links into Page Studio (review T9-I1): choosing one leaves the page and stores
                  nothing; Tab moves card to card, Enter follows the link. */}
              <TemplateLinkCards
                plan={offer.plan}
                name={profile.displayName}
                labelledBy={`${id}-templates`}
              />
              <button
                type="button"
                className="acx-glink"
                onClick={() => {
                  setSkipped(true);
                  (dashboardLink.current ?? heading.current)?.focus();
                }}
              >
                {TEMPLATE_UI.skip}
              </button>
            </section>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="acx acx--entry acx--in"
      data-account-poster={`welcome-${step}`}
    >
      <div className="acx-w">
        <div className="acx-wl">
          <section className="acx-c" aria-labelledby={`${id}-title`}>
            <p className="acx-step">Step {position + 1} of 3</p>

            {step === 'about' && (
              <form onSubmit={saveAbout} noValidate className="acx-form">
                <h1 id={`${id}-title`} ref={heading} tabIndex={-1}>
                  What should people call you?
                </h1>
                <p className="acx-p1">
                  People tip faces they recognise. You can change all of this
                  later.
                </p>
                <InputField
                  id={`${id}-name`}
                  label="Your name"
                  maxLength={60}
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  hint="The name supporters know you by."
                  error={error === NAME_REFUSED ? error : undefined}
                />
                <InputField
                  id={`${id}-role`}
                  label="What you do"
                  maxLength={60}
                  value={role}
                  onChange={(event) => setRole(event.target.value)}
                  hint="For example: Barista at Café Ola."
                />
                {error !== NAME_REFUSED && alert(error)}
                {actions(
                  () => go('hello'),
                  () => go('bio'),
                  'Skip for now',
                  {
                    label: 'Continue',
                    busyLabel: 'Saving…',
                    type: 'submit',
                  },
                )}
              </form>
            )}

            {step === 'bio' && (
              <form onSubmit={saveBio} noValidate className="acx-form">
                <h1 id={`${id}-title`} ref={heading} tabIndex={-1}>
                  {firstName
                    ? `Nice to meet you, ${firstName}.`
                    : 'Nice to meet you.'}
                  <span>Say a line about you.</span>
                </h1>
                <TextareaField
                  id={`${id}-bio`}
                  label="A line about you"
                  maxLength={280}
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                  placeholder="What you make, who you help, or why a tip means a lot."
                  hint={`${bio.length}/280 characters. Shown on your page.`}
                />
                {alert(error)}
                {actions(
                  () => go('about'),
                  () => go('live'),
                  'Skip for now',
                  {
                    label: 'Continue',
                    busyLabel: 'Saving…',
                    type: 'submit',
                  },
                )}
              </form>
            )}

            {step === 'live' && (
              <div className="acx-form">
                <h1 id={`${id}-title`} ref={heading} tabIndex={-1}>
                  Ready to put your page online?
                </h1>
                <p className="acx-p1">
                  Right now only you can see it. Once it’s live, anyone with
                  your link or QR code can tip you. You can take it offline any
                  time in Settings.
                </p>
                {profile.suspended && (
                  <Slip
                    tone="neutral"
                    title="Your page can’t go live right now"
                  >
                    TipMe has paused your page. Your dashboard explains why.
                  </Slip>
                )}
                {alert(error)}
                {actions(
                  () => go('bio'),
                  () => go('done'),
                  'Not yet',
                  {
                    label: 'Make my page live',
                    busyLabel: 'Going live…',
                    type: 'button',
                    onClick: () => void goLive(),
                    disabled: profile.suspended,
                  },
                )}
              </div>
            )}
          </section>

          <PhonePreview
            handle={profile.handle}
            name={name.trim()}
            role={role.trim()}
            bio={bio.trim()}
            host={host}
          />
        </div>
      </div>
    </div>
  );
}
