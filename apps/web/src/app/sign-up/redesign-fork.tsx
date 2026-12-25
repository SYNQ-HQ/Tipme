'use client';
import Link from 'next/link';
import { useId, useState, type FormEvent } from 'react';
import { JoinCard } from '@/components/pub/join-card';
import { PubButton } from '@/components/pub/pub-parts';
import type { ForkChoice } from './fork';

/** "Have a page? Sign in", under sign up's first steps. */
export function HaveAPage() {
  return (
    <p className="pub-switch">
      Have a page?{' '}
      <Link className="pub-link" href="/sign-in">
        Sign in
      </Link>
    </p>
  );
}

/** "What brings you to TipMe?": today's two choices and check (SignUpFork), as the redesign draws them. */
export function RedesignFork({
  onChoose,
}: {
  onChoose: (choice: ForkChoice) => void;
}) {
  const id = useId();
  const [choice, setChoice] = useState<ForkChoice | null>(null);
  const [missed, setMissed] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (choice) onChoose(choice);
    else setMissed(true);
  };
  const option = (value: ForkChoice, title: string, text: string) => (
    <label className="pub-pick">
      <input
        type="radio"
        name={`${id}-path`}
        value={value}
        checked={choice === value}
        onChange={() => {
          setChoice(value);
          setMissed(false);
        }}
      />
      <span>
        <b>{title}</b>
        <small>{text}</small>
      </span>
    </label>
  );
  return (
    <JoinCard peek={missed ? 'wonder' : 'glad'}>
      <form className="pub-form" onSubmit={submit} noValidate>
        <h1 id={`${id}-question`}>What brings you to TipMe?</h1>
        <div
          role="radiogroup"
          aria-labelledby={`${id}-question`}
          aria-describedby={missed ? `${id}-error` : undefined}
          className="pub-picks"
        >
          {option('tipped', 'Get tipped', 'Your own page and QR code.')}
          {option(
            'business',
            'For my business',
            'Codes for your places. Tips reach your staff.',
          )}
        </div>
        {missed && (
          <p className="pub-bad" role="alert" id={`${id}-error`}>
            Choose one. You can add the other later.
          </p>
        )}
        <PubButton kind="go" type="submit">
          Continue
        </PubButton>
      </form>
      <HaveAPage />
      <p className="pub-hint pub-hint--middle">
        Invited to work somewhere? Open the link in your invitation.
      </p>
    </JoinCard>
  );
}
