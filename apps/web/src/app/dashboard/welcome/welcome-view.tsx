'use client';
import Link from 'next/link';
import {
  ActionLink,
  Button,
  InputField,
  Slip,
  Surface,
  TextareaField,
} from '@tipme/ui';
import { STANDARD_TIP_PRESETS_MINOR } from '@tipme/domain';
import { ClaimMoment } from '@/components/account/claim-moment';
import { Arrow } from '@/components/brand';
import { Money } from '@/components/money';
import { TemplateLinkCards } from '../studio/template-link-cards';
import { TEMPLATE_UI } from '../studio/template-model';
import { welcomeLiveLede } from '@/lib/welcome-bank-next';
import { initialsFor, useWelcome } from './use-welcome';

/**
 * The person's page as supporters will meet it, updating while they type. It mirrors the fields
 * on this screen only; nothing is saved until the step's own save.
 */
function PagePreview({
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
    <aside className="welcome-preview" aria-label="Preview of your page">
      <div className="welcome-preview__cover" aria-hidden="true" />
      <div className="welcome-preview__body">
        <span className="welcome-preview__avatar" aria-hidden="true">
          {initialsFor(name || handle)}
        </span>
        <h2 className="welcome-preview__name">{name || handle}</h2>
        <p className="welcome-preview__handle">
          {host ? `${host}/@${handle}` : `@${handle}`}
        </p>
        {role && <p className="welcome-preview__role">{role}</p>}
        {bio && <p className="welcome-preview__bio">{bio}</p>}
        <div className="welcome-preview__amounts" aria-hidden="true">
          {STANDARD_TIP_PRESETS_MINOR.map((amount) => (
            <span key={amount} className="tm-well">
              <Money minor={Number(amount)} />
            </span>
          ))}
        </div>
      </div>
    </aside>
  );
}

/**
 * The onboarding event after a handle is claimed: a welcome, three skippable steps that save as
 * they go, and the moment the page goes live. Nothing here is required to use TipMe.
 */
export function WelcomeView() {
  // The steps, saves and focus moves live in useWelcome (shared with the poster welcome).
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

  if (step === 'hello')
    return (
      <>
        {moment && (
          <ClaimMoment handle={profile.handle} host={host} onDone={endMoment} />
        )}
        <section
          className="welcome welcome--hello"
          aria-labelledby={`${id}-title`}
          inert={moment}
        >
          <p className="welcome-pill">You’re in</p>
          <h1
            id={`${id}-title`}
            className="welcome-title"
            ref={heading}
            tabIndex={-1}
          >
            Welcome to TipMe.
          </h1>
          <p className="welcome-lede">
            <strong>@{profile.handle}</strong> is yours now. Let’s make your
            page feel like you. It takes about a minute, and you can skip
            anything.
          </p>
          <Surface material="instrument" className="welcome-card welcome-plan">
            <ol>
              <li className="is-done">Claim your username</li>
              <li>Tell people your name and what you do</li>
              <li>Add a line about you</li>
              <li>Put your page online and share it</li>
            </ol>
            <Button
              variant="continue"
              className="welcome-continue"
              onClick={() => go('about')}
            >
              Let’s set up your page <Arrow />
            </Button>
            <Link className="welcome-later" href="/dashboard">
              I’ll do this later
            </Link>
          </Surface>
        </section>
      </>
    );

  if (step === 'done')
    return (
      <section
        className="welcome welcome--done"
        aria-labelledby={`${id}-title`}
      >
        <div className="welcome-moment" aria-hidden="true">
          <span>✓</span>
        </div>
        <h1
          id={`${id}-title`}
          className="welcome-title"
          ref={heading}
          tabIndex={-1}
        >
          {live
            ? `You’re all set${firstName ? `, ${firstName}` : ''}.`
            : `You’re set up${firstName ? `, ${firstName}` : ''}.`}
        </h1>
        <p className="welcome-lede">
          {live
            ? welcomeLiveLede(tipsStartSoon)
            : 'Your page is ready but not online yet. You can put it online from Settings whenever you like.'}
        </p>
        <Surface material="instrument" className="welcome-card welcome-share">
          <p className="welcome-share__label">Your link</p>
          <p className="welcome-share__link">{link}</p>
          <div className="welcome-share__actions">
            <Button variant="secondary" onClick={() => void copyLink()}>
              Copy link
            </Button>
            <ActionLink variant="secondary" href="/dashboard/qr">
              Get my QR code
            </ActionLink>
            <ActionLink variant="secondary" href={`/@${profile.handle}`}>
              See my page
            </ActionLink>
          </div>
          <p role="status" className="tm-hint">
            {copied}
          </p>
          {!actionsReady ? (
            <div className="welcome-hold" aria-hidden="true" />
          ) : bankNext ? (
            <>
              <p className="welcome-next">{bankNext.line}</p>
              <ActionLink
                ref={dashboardLink}
                variant="continue"
                className="welcome-continue"
                href={bankNext.action.href}
              >
                {bankNext.action.label} <Arrow />
              </ActionLink>
              <ActionLink
                variant="secondary"
                className="welcome-continue"
                href="/dashboard"
              >
                Go to my dashboard
              </ActionLink>
            </>
          ) : (
            <ActionLink
              ref={dashboardLink}
              variant="continue"
              className="welcome-continue"
              href="/dashboard"
            >
              Go to my dashboard <Arrow />
            </ActionLink>
          )}
        </Surface>
        {/* Below the share card, so its arrival never moves what is already on screen. */}
        {offer && !skipped && (
          <section
            className="welcome-templates"
            aria-labelledby={`${id}-templates`}
          >
            <h2 id={`${id}-templates`} className="welcome-templates__title">
              {TEMPLATE_UI.setupHeading}
            </h2>
            {/* Links into Page Studio (review T9-I1): choosing one leaves the page and stores
                nothing; Tab moves card to card, Enter follows the link. */}
            <TemplateLinkCards
              plan={offer.plan}
              name={profile.displayName}
              labelledBy={`${id}-templates`}
            />
            {/* The setup's own quiet way past ("I’ll do this later"): nothing on it animates but
                transform and opacity (the owner's smoothness test). */}
            <button
              type="button"
              className="welcome-later welcome-templates__skip"
              onClick={() => {
                setSkipped(true);
                (dashboardLink.current ?? heading.current)?.focus();
              }}
            >
              {TEMPLATE_UI.skip}
            </button>
          </section>
        )}
      </section>
    );

  return (
    <section className="welcome welcome--setup" aria-labelledby={`${id}-title`}>
      <div className="welcome-step">
        <p className="welcome-eyebrow">Step {position + 1} of 3</p>

        {step === 'about' && (
          <form onSubmit={saveAbout} noValidate className="welcome-form">
            <h1
              id={`${id}-title`}
              className="welcome-heading"
              ref={heading}
              tabIndex={-1}
            >
              What should people call you?
            </h1>
            <p className="welcome-copy">
              People tip faces they recognise. You can change all of this later.
            </p>
            <InputField
              id={`${id}-name`}
              label="Your name"
              maxLength={60}
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              hint="The name supporters know you by."
            />
            <InputField
              id={`${id}-role`}
              label="What you do"
              maxLength={60}
              value={role}
              onChange={(event) => setRole(event.target.value)}
              hint="For example: Barista at Café Ola."
            />
            {error && (
              <p className="tm-field-error" role="alert">
                {error}
              </p>
            )}
            <div className="welcome-actions">
              <Button variant="quiet" onClick={() => go('hello')}>
                Back
              </Button>
              <Button variant="quiet" onClick={() => go('bio')}>
                Skip for now
              </Button>
              <Button
                variant="continue"
                className="welcome-continue"
                type="submit"
                disabled={busy}
                aria-busy={busy}
              >
                {busy ? 'Saving…' : 'Continue'} <Arrow />
              </Button>
            </div>
          </form>
        )}

        {step === 'bio' && (
          <form onSubmit={saveBio} noValidate className="welcome-form">
            <h1
              id={`${id}-title`}
              className="welcome-heading"
              ref={heading}
              tabIndex={-1}
            >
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
            {error && (
              <p className="tm-field-error" role="alert">
                {error}
              </p>
            )}
            <div className="welcome-actions">
              <Button variant="quiet" onClick={() => go('about')}>
                Back
              </Button>
              <Button variant="quiet" onClick={() => go('live')}>
                Skip for now
              </Button>
              <Button
                variant="continue"
                className="welcome-continue"
                type="submit"
                disabled={busy}
                aria-busy={busy}
              >
                {busy ? 'Saving…' : 'Continue'} <Arrow />
              </Button>
            </div>
          </form>
        )}

        {step === 'live' && (
          <div className="welcome-form">
            <h1
              id={`${id}-title`}
              className="welcome-heading"
              ref={heading}
              tabIndex={-1}
            >
              Ready to put your page online?
            </h1>
            <p className="welcome-copy">
              Right now only you can see it. Once it’s live, anyone with your
              link or QR code can tip you. You can take it offline any time in
              Settings.
            </p>
            {profile.suspended && (
              <Slip tone="neutral" title="Your page can’t go live right now">
                TipMe has paused your page. Your dashboard explains why.
              </Slip>
            )}
            {error && (
              <p className="tm-field-error" role="alert">
                {error}
              </p>
            )}
            <div className="welcome-actions">
              <Button variant="quiet" onClick={() => go('bio')}>
                Back
              </Button>
              <Button variant="quiet" onClick={() => go('done')}>
                Not yet
              </Button>
              <Button
                variant="continue"
                className="welcome-continue"
                disabled={busy || profile.suspended}
                aria-busy={busy}
                onClick={() => void goLive()}
              >
                {busy ? 'Going live…' : 'Make my page live'} <Arrow />
              </Button>
            </div>
          </div>
        )}
      </div>

      <PagePreview
        handle={profile.handle}
        name={name.trim()}
        role={role.trim()}
        bio={bio.trim()}
        host={host}
      />
    </section>
  );
}
