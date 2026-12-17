'use client';
import Link from 'next/link';
import { useId, useState, type FormEvent } from 'react';
import { GoButton } from '@/components/account-poster/account-poster';
import type { ForkChoice } from './fork';

/**
 * "What brings you to TipMe?" in the poster card (account entry board A3, the fork states). The
 * same two choices of the same weight, the same check and words as today's SignUpFork.
 */
export function PosterSignUpFork({
  onChoose,
}: {
  onChoose: (choice: ForkChoice) => void;
}) {
  const id = useId();
  const [choice, setChoice] = useState<ForkChoice | null>(null);
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!choice) {
      setError('Choose one to continue. You can add the other later.');
      return;
    }
    onChoose(choice);
  };
  const option = (value: ForkChoice, title: string, text: string) => (
    <label
      className={`acx-ch${choice === value ? ' is-on' : ''}${error ? ' is-bad' : ''}`}
    >
      <input
        type="radio"
        name={`${id}-path`}
        value={value}
        checked={choice === value}
        onChange={() => {
          setChoice(value);
          setError('');
        }}
      />
      <span>
        <b>{title}</b>
        <small>{text}</small>
      </span>
    </label>
  );
  return (
    <>
      <form className="acx-form" onSubmit={submit} noValidate>
        <div
          role="radiogroup"
          aria-labelledby={`${id}-question`}
          aria-describedby={error ? `${id}-error` : undefined}
          className="acx-fork"
        >
          <h2 id={`${id}-question`}>What brings you to TipMe?</h2>
          {option(
            'tipped',
            'Get tipped',
            'Your own page and QR code. For anyone who gets thanked.',
          )}
          {option(
            'business',
            'For businesses',
            'A page and codes for your places. Tips reach your staff.',
          )}
        </div>
        {error && (
          <p className="tm-field-error" role="alert" id={`${id}-error`}>
            {error}
          </p>
        )}
        <GoButton>Continue</GoButton>
        <p className="acx-p1">
          Invited to work somewhere? Open the link in your invitation instead.
        </p>
      </form>
      <p className="acx-sw">
        Already have a page? <Link href="/sign-in">Sign in</Link>
      </p>
    </>
  );
}
