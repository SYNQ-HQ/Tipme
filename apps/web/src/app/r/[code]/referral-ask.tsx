'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { PubButton, pubButton } from '@/components/pub/pub-parts';
import { getDeviceSignals, referralApi } from '@/lib/referral-client';
import {
  referralQuestion,
  runReferralVisit,
  type ReferralConfigAnswer,
} from '@/lib/referral-flow';

type Step = 'looking' | 'ask' | 'saving' | 'going';

/** What Yes would save, said before it is asked for. */
const saves = (device: boolean) =>
  `${
    device
      ? 'Yes saves a cookie with their code in this browser. We also keep a one-way code made from your browser and device, in case the cookie is cleared. Both go after 30 days.'
      : 'Yes saves one cookie with their code in this browser. It goes after 30 days.'
  } No saves nothing.`;

const QUESTION =
  'You opened someone’s invite link. Can we remember it, so they get the credit if you join?';

const Changing = () => (
  <p className="pub-recall__later">
    You can change your mind on the{' '}
    <Link href="/legal/privacy#referral-links" prefetch={false}>
      Privacy page
    </Link>
    .
  </p>
);

/**
 * A referral link, redesigned: a welcome that asks before anything is saved (approved on the review
 * board, 27 Dec 2026). The same for every code, so it never says whether one is real. The two
 * answers look alike and either one goes on to `next` (already cleaned on the server); Yes does
 * the visit the other looks do by themselves (runReferralVisit). Nothing about the device is read
 * before Yes. Without JavaScript the answers are links: Yes is the API's own, which saves the cookie.
 */
export function ReferralAsk({
  code,
  next,
  through,
}: {
  code: string;
  next: string;
  through: string;
}) {
  const [step, setStep] = useState<Step>('looking');
  const [config, setConfig] = useState<ReferralConfigAnswer | null>(null);
  const answered = useRef(false);

  useEffect(() => {
    let here = true;
    void referralQuestion(referralApi).then((found) => {
      if (!here) return;
      setConfig(found.config);
      if (found.ask) setStep('ask');
      else location.replace(next);
    });
    // Restored whole by Back, after an answer: it can be answered again.
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      answered.current = false;
      setStep((now) => (now === 'looking' ? now : 'ask'));
    };
    addEventListener('pageshow', restored);
    return () => {
      here = false;
      removeEventListener('pageshow', restored);
    };
  }, [next]);

  const answer = (yes: boolean) => {
    if (answered.current || !config) return;
    answered.current = true;
    if (!yes) {
      setStep('going');
      location.replace(next);
      return;
    }
    setStep('saving');
    void runReferralVisit({
      code,
      next,
      through,
      config,
      api: referralApi,
      collect: getDeviceSignals,
      replace: (to) => location.replace(to),
    });
  };

  const asking = step === 'ask' || step === 'saving';
  const device = config?.state === 'on' && config.config.deviceMatch;
  return (
    <div className="pub-hello">
      <HeartButton mood="glad" />
      <div role="status">
        <h1>Welcome to TipMe</h1>
        {asking ? (
          <p>{QUESTION}</p>
        ) : (
          <p className="pub-recall__going">
            Come on in{' '}
            <span className="pub-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </p>
        )}
      </div>
      {asking && (
        <div className="pub-recall">
          <p>{saves(device)}</p>
          <div className="pub-recall__two">
            <PubButton busy={step === 'saving'} onClick={() => answer(true)}>
              {step === 'saving' ? 'Saving' : 'Yes, remember it'}
            </PubButton>
            <PubButton
              disabled={step === 'saving'}
              onClick={() => answer(false)}
            >
              No, don’t
            </PubButton>
          </div>
          <Changing />
        </div>
      )}
      <noscript>
        <style>{'.pub-recall__going{display:none}'}</style>
        <p>{QUESTION}</p>
        <div className="pub-recall">
          <p>{saves(false)}</p>
          <div className="pub-recall__two">
            <a className={pubButton()} href={through}>
              Yes, remember it
            </a>
            <a className={pubButton()} href={next}>
              No, don’t
            </a>
          </div>
          <Changing />
        </div>
      </noscript>
    </div>
  );
}
