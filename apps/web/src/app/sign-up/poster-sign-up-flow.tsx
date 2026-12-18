'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { InputField } from '@tipme/ui';
import {
  AccountProgress,
  AccountStage,
  CardSkeleton,
  CardSlip,
  CheckIcon,
  GoButton,
  HandleLink,
  SIGN_UP_PROMISES,
  type PosterProps,
} from '@/components/account-poster/account-poster';
import { PosterEmailCodeForm } from '@/components/account-poster/poster-email-code-form';
import { useHandleClaim } from '@/components/account/use-handle-claim';
import { useSiteHost } from '@/lib/site-host';
import { PosterBusinessSteps } from './poster-business-steps';
import { PosterSignUpFork } from './poster-fork';
import { useSignUpFlow } from './use-sign-up-flow';

const TITLE_ID = 'sign-up-title';

/**
 * The poster sign-up (account entry board A3–A5) behind the dashboard_poster switch: "Your page, in
 * a minute." on purple, or "Your business on TipMe." on ink for business sign-up, beside the card,
 * with the three promises. The steps are today's (useSignUpFlow): the same session check, fork,
 * email and code, handle claim, business steps and redirects.
 */
export function PosterSignUpFlow({
  todayLede,
  businessSignup = false,
}: {
  todayLede: ReactNode;
  /** The business_signup switch, from /health/release, read on the server. */
  businessSignup?: boolean;
}) {
  const {
    step,
    setStep,
    hint,
    business,
    steps,
    current,
    intro,
    businessClosed,
    choose,
    onClaimed,
    onCodeStep,
    onSignedIn,
  } = useSignUpFlow({ todayLede, businessSignup });
  const host = useSiteHost();

  const progress = (
    <AccountProgress
      label={business ? 'Signing up your business' : 'Creating your page'}
      steps={steps}
      current={current}
    />
  );

  // A5: the username is the giant thing, so the handle step draws its own poster.
  if (step === 'handle')
    return (
      <HandleStage initial={hint} onClaimed={onClaimed} progress={progress} />
    );

  const poster: PosterProps = {
    ink: business,
    chip: business ? 'For businesses' : 'Create your page',
    title: intro.title,
    highlight: business ? 'TipMe.' : 'minute.',
    titleId: TITLE_ID,
    lede: intro.lede,
    sticker: !business,
    // From the landing claim (?handle=): the link to come, while they do the email and the code
    // (board question 8). Only once the check is done: the handle is read in the browser.
    after:
      hint && !business && step === 'email' ? (
        <HandleLink host={host} handle={hint} />
      ) : undefined,
  };

  return (
    <AccountStage poster={poster} promises={SIGN_UP_PROMISES}>
      {step === 'checking' ? (
        <CardSkeleton label="Checking whether you’re signed in" />
      ) : step === 'fork' ? (
        <PosterSignUpFork onChoose={choose} />
      ) : (
        <>
          {progress}
          {businessClosed && (
            <CardSlip tone="info" title="Business accounts aren’t open yet.">
              You can make a personal page now.
            </CardSlip>
          )}
          {step === 'business' || step === 'location' ? (
            <PosterBusinessSteps onStepChange={setStep} />
          ) : (
            <>
              <PosterEmailCodeForm
                referralField
                onStepChange={onCodeStep}
                onSignedIn={onSignedIn}
              />
              <p className="acx-sw">
                Already have a page? <Link href="/sign-in">Sign in</Link>
              </p>
            </>
          )}
        </>
      )}
    </AccountStage>
  );
}

/**
 * A5 Choose your username: the link itself, huge on the poster and following the field. The steps
 * are today's (useHandleClaim): the same 300 ms check, words and claim; after the server confirms,
 * the welcome plays the claim moment once (A6).
 */
function HandleStage({
  initial,
  onClaimed,
  progress,
}: {
  initial: string;
  onClaimed: () => void;
  progress: ReactNode;
}) {
  const { id, host, raw, type, available, message, error, busy, claim } =
    useHandleClaim({ onClaimed, initial });
  return (
    <AccountStage
      promises={SIGN_UP_PROMISES}
      poster={{
        chip: 'Your username',
        title: 'Your page, in a minute.',
        titleId: TITLE_ID,
        srTitle: true,
        mid: <HandleLink host={host} handle={raw.trim()} />,
      }}
    >
      {progress}
      <form className="acx-form" onSubmit={claim} noValidate>
        <h2>Choose your username</h2>
        <p className="acx-p1">
          It becomes your link, so choose one you’ll keep. Changing it later is
          part of TipMe Pro.
        </p>
        <InputField
          id={`${id}-handle`}
          label="Username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={30}
          value={raw}
          onChange={(event) => type(event.target.value)}
          error={message || error || undefined}
        />
        <p aria-live="polite" className="acx-ok">
          {available && <CheckIcon />}
          {available ? `@${available} is available` : ''}
        </p>
        <GoButton busy={busy} disabled={!available}>
          {available ? `Claim @${available}` : 'Claim username'}
        </GoButton>
      </form>
    </AccountStage>
  );
}
