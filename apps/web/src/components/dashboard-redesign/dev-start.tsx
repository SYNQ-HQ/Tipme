'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useRecipient } from '@/components/account/recipient-context';
import { docs } from '@/components/dashboard-poster/developers/parts';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { developerHref } from '@/lib/developers/developer-paths';
import { stepsOf } from '@/lib/developers/developer-words';
import { checkoutCall, firstCall } from '@/lib/redesign-developers';
import { amountOptions } from '@/lib/tip-amounts';
import { Copyable } from './dev-parts';
import { RedesignDevelopers, type Dev } from './developers';

const GUIDES: [string, string][] = [
  ['Quick start', docs.quickStart],
  ['Keys and scopes', docs.keys],
  ['Test mode', docs.testMode],
  ['Webhooks', docs.webhooks],
  ['Errors', docs.errors],
  ['API reference', docs.reference],
  ['Status', 'https://status.usetipme.xyz'],
];

/** Start: five steps that tick themselves, from what the account has really done, and the guides. */
export const DevStart = () => (
  <RedesignDevelopers tab="start">
    {(dev) => <Start dev={dev} />}
  </RedesignDevelopers>
);

function Start({ dev }: { dev: Dev }) {
  const { profile } = useRecipient();
  const { modes, steps } = dev.overview;
  const { done, now, count } = stepsOf(steps);
  const button = (href: string, words: string) => (
    <Link className="dr-btn dr-btn--purple dr-btn--small" href={href}>
      {words}
    </Link>
  );
  const list: { title: string; words: string; act: ReactNode }[] = [
    {
      title: 'Make a test key',
      words: 'No real money moves.',
      act: button(`${developerHref.keys}?make=test`, 'Make a key'),
    },
    {
      title: 'Make your first call',
      words: 'Put your key in, then paste this into a terminal.',
      act: <Copyable text={firstCall} />,
    },
    {
      title: 'Make a test payment',
      words:
        'Open the link this answers with, then press “Pay (test)”. The amount is in kobo.',
      act: (
        <Copyable
          text={checkoutCall(
            profile.handle,
            amountOptions(profile.tipAmounts).minMinor,
          )}
        />
      ),
    },
    {
      title: 'Get told about tips',
      words: 'Add a webhook in Test.',
      act: button(`${developerHref.webhooks}?add=test`, 'Add a webhook'),
    },
    {
      title: 'Go live',
      words: modes.live
        ? 'Make a live key. Live keys take real money.'
        : 'Live isn’t open yet. We’ll keep your place.',
      act: modes.live
        ? button(`${developerHref.keys}?make=live`, 'Make a live key')
        : null,
    },
  ];
  return (
    <>
      <section className="dr-panel">
        <h2>{count === list.length ? 'You’re live' : 'Get set up'}</h2>
        <ol className="dr-steps5">
          {list.map((step, i) => (
            <li
              key={step.title}
              data-state={done[i] ? 'done' : i === now ? 'now' : 'next'}
              aria-current={i === now ? 'step' : undefined}
            >
              <i aria-hidden="true">
                {done[i] ? <NavIcon name="check" /> : i + 1}
              </i>
              <div>
                <b>{step.title}</b>
                {done[i] ? (
                  <small>Done</small>
                ) : (
                  i === now && (
                    <>
                      <small>{step.words}</small>
                      {step.act}
                    </>
                  )
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section className="dr-card">
        <div className="dr-card__top">
          <h2>Guides</h2>
        </div>
        <nav className="dr-guides" aria-label="Guides">
          {GUIDES.map(([name, href]) => (
            <a key={name} href={href} target="_blank" rel="noreferrer">
              {name}
              <span className="sr-only"> (opens in a new tab)</span>
              <NavIcon name="chev" />
            </a>
          ))}
        </nav>
      </section>
    </>
  );
}
