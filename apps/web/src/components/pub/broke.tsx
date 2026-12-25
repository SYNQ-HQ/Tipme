'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import type {
  BrokeKind,
  BrokePosterProps,
} from '@/components/public-poster/broke-poster';
import { Wordmark } from '@/components/brand';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import PubSheet from './pub-sheet';
import PubLilacSheet from './pub-lilac-sheet';
import { PubFrame } from './pub-frame';
import { PubButton, PubNote, pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';

// The redesigned error screens (approved on the review board, 25 Dec 2026), behind the
// dashboard_redesign switch. Only the error screens load this module, and only once the switch is
// known to be on, so its sheets are never linked on a page that doesn't show it.

const WORDS: Record<BrokeKind, { title: string; say: string }> = {
  page: {
    title: 'This page didn’t load',
    say: 'It’s a problem on our side. Try again in a moment.',
  },
  person: {
    title: 'Let’s try that again',
    say: 'We couldn’t load this page. No tip has been sent, so nothing is lost.',
  },
  global: {
    title: 'Something went wrong on our side',
    say: 'TipMe didn’t load. Nothing you did caused it.',
  },
};

/**
 * The site's own frame has failed: the logo and the words alone, with nothing that needs the rest of
 * the site to work.
 */
function Bare({ children }: { children: ReactNode }) {
  return (
    <div className="pub" data-tone="lilac" data-pub="global-error">
      <div className="pub-head">
        <span className="pub-logo">
          <Wordmark className="pub-mark" />
        </span>
      </div>
      <main id="main" className="pub-main">
        {children}
      </main>
    </div>
  );
}

/**
 * The heart is only on a person's page, where nothing has been sent yet: the others can appear in the
 * middle of paying, where a face could look careless.
 */
export default function Broke({ kind, digest, reset }: BrokePosterProps) {
  const { title, say } = WORDS[kind];
  const screen = (
    <PubQuiet
      title={title}
      heart={
        kind === 'person' && (
          <div className="pub-one__heart">
            <HeartButton mood="wonder" />
          </div>
        )
      }
      after={
        kind !== 'person' && (
          <PubNote tone="info">
            If you were sending a tip, nothing was charged without your
            confirmation.
          </PubNote>
        )
      }
      actions={
        <>
          <PubButton kind="go" onClick={reset}>
            Try again
          </PubButton>
          {kind !== 'global' && (
            <Link className={pubButton()} href="/">
              Go to TipMe
            </Link>
          )}
          {digest && (
            <p className="pub-hint pub-hint--middle">Reference: {digest}</p>
          )}
        </>
      }
    >
      {say}
    </PubQuiet>
  );
  return (
    <>
      <PubSheet />
      <PubLilacSheet />
      {kind === 'global' ? (
        <Bare>{screen}</Bare>
      ) : (
        <PubFrame tone="lilac" label={`${kind}-error`}>
          {screen}
        </PubFrame>
      )}
    </>
  );
}
