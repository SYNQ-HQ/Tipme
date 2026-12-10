'use client';
import Link from 'next/link';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@tipme/ui';

// Business sign-up, Task D3: "What brings you to TipMe?" Two choices of the same weight, so a
// market trader and a restaurant owner both feel expected. Redrawn as two cards in the marketing
// design system (10 Dec 2026); the question, the choices' words and the error are unchanged.

export type ForkChoice = 'tipped' | 'business';

const ICONS: Record<ForkChoice, ReactNode> = {
  // A person: head and shoulders.
  tipped: (
    <path d="M12 3.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.5 20.5c0-4.1 3.4-7 7.5-7s7.5 2.9 7.5 7" />
  ),
  // A storefront: awning above a door.
  business: (
    <path d="M4 9.5 5.5 4h13L20 9.5ZM4 9.5c0 1.4 1.1 2.5 2.7 2.5S9.3 10.9 9.3 9.5c0 1.4 1.1 2.5 2.7 2.5s2.7-1.1 2.7-2.5c0 1.4 1.1 2.5 2.6 2.5S20 10.9 20 9.5M5.5 12v8.5h13V12M10 20.5v-5h4v5" />
  ),
};

// What each path gives, in the words the rest of the site already uses.
const PERKS: Record<ForkChoice, readonly string[]> = {
  tipped: ['Your link', 'Your QR code', 'Withdraw to your bank'],
  business: ['One code per place', 'Invite your team', 'Customer notes'],
};

export function SignUpFork({
  onChoose,
  onPick,
}: {
  onChoose: (choice: ForkChoice) => void;
  /** Called as soon as a card is picked (before Continue), for the stage's preview. */
  onPick?: (choice: ForkChoice) => void;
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
    <label className="fork-card" data-value={value}>
      <input
        type="radio"
        className="fork-card__input"
        name={`${id}-path`}
        value={value}
        checked={choice === value}
        onChange={() => {
          setChoice(value);
          setError('');
          onPick?.(value);
        }}
      />
      <span className="fork-card__icon" aria-hidden="true">
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {ICONS[value]}
        </svg>
      </span>
      <span className="fork-card__words">
        <strong>{title}</strong>
        <span>{text}</span>
        <span className="fork-card__perks">
          {PERKS[value].map((perk) => (
            <span key={perk}>{perk}</span>
          ))}
        </span>
      </span>
      <span className="fork-card__check" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14">
          <path
            d="M3.5 8.5l3 3 6-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </label>
  );
  return (
    <form className="auth-form sign-up-fork" onSubmit={submit} noValidate>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-question`}
        aria-describedby={error ? `${id}-error` : undefined}
        className="sign-up-fork__choices"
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
      <Button type="submit" variant="continue">
        Continue
      </Button>
      <p className="tm-hint">
        Invited to work somewhere? Open the link in your invitation instead.
      </p>
      <p className="auth-switch">
        Already have a page? <Link href="/sign-in">Sign in</Link>
      </p>
    </form>
  );
}
