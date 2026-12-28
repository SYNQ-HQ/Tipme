'use client';
import type { ReactNode } from 'react';
import { developerHref } from '@/lib/developers/developer-paths';
import { sayFor, stepsOf } from '@/lib/developers/developer-words';
import { DevelopersFrame, type DevContext } from './developers-frame';
import {
  Card,
  CopyPill,
  DocLink,
  docs,
  Head,
  Icon,
  LiveClosed,
  Mono,
  Pill,
  Say,
  Word,
} from './parts';

// D1 Developers home (board D1, approved 18 Dec 2026): L1, opens with a giant mode word. The steps
// tick themselves from real data (overview), each on its own; the first not done is "now" and
// carries its action.

const CURL = `curl https://open.usetipme.xyz/v1/me \\
  -H "Authorization: Bearer $TIPME_SECRET_KEY"`;

const DOC_LINKS: [string, string, string][] = [
  ['Quick start', 'Five minutes to your first call', docs.quickStart],
  ['API keys and scopes', 'Test and live, secret and publishable', docs.keys],
  ['Test mode', 'The pretend pay page and test events', docs.testMode],
  ['Webhooks', 'Events, signatures and retries', docs.webhooks],
  ['Errors', 'Every error code and what to do', docs.errors],
  ['API reference', 'Every route, with examples', docs.reference],
];

export function DevelopersHome() {
  return (
    <DevelopersFrame tab="d1" testId="developers-home">
      {(ctx) => <Home ctx={ctx} />}
    </DevelopersFrame>
  );
}

function Home({ ctx }: { ctx: DevContext }) {
  const { overview, mode, setMode, sub } = ctx;
  const liveOpen = overview.modes.live;
  const liveClosed = mode === 'live' && !liveOpen;
  const { done, now, count } = stepsOf(overview.steps);
  const makeTest = `${developerHref.keys}?make=test`;
  const makeLive = `${developerHref.keys}?make=live`;
  const steps: [string, ReactNode, ReactNode][] = [
    [
      'Make a test secret key',
      <>
        Test keys start with <Mono>tm_test_sk_</Mono> and never touch real
        money.
      </>,
      <div className="dpd-btns" key="a">
        <Pill tone="p" sm icon="plus" href={makeTest}>
          Make a test key
        </Pill>
      </div>,
    ],
    [
      'Make your first call',
      'Put the key in an environment variable on your server, then ask TipMe who you are.',
      <div key="a">
        <pre className="dpd-code">
          <code>{CURL}</code>
        </pre>
        <div className="dpd-btns" style={{ marginTop: 8 }}>
          <CopyPill value={CURL} tone="ghost" />
        </div>
      </div>,
    ],
    [
      'Start a test checkout and pay it',
      <>
        Make a checkout with <Mono>POST /v1/checkouts</Mono>, open its link and
        press “Pay (test)” on the pretend pay page.
      </>,
      <div className="dpd-btns" key="a">
        <DocLink href={docs.reference}>How checkouts work</DocLink>
      </div>,
    ],
    [
      'Add a test webhook endpoint',
      'Optional. Your server gets a signed message when a checkout is paid or runs out of time.',
      <div className="dpd-btns" key="a">
        <Pill tone="ghost" sm href={`${developerHref.webhooks}?add=test`}>
          Add an endpoint
        </Pill>
      </div>,
    ],
    [
      'Make a live key',
      liveOpen
        ? 'Live keys take real tips on your own pages. A code is emailed to you first.'
        : 'When the live API opens. Live keys take real tips on your own pages.',
      liveOpen ? (
        <div className="dpd-btns" key="a">
          <Pill tone="p" sm icon="plus" href={makeLive}>
            Make a live key
          </Pill>
        </div>
      ) : null,
    ],
  ];

  const first = mode === 'test' && count === 0;
  const acts = liveClosed ? (
    <Pill tone="k" onClick={() => setMode('test')}>
      Switch to Test
    </Pill>
  ) : mode === 'live' ? (
    <>
      <Pill tone="p" icon="plus" href={makeLive}>
        Make a live key
      </Pill>
      <Pill tone="ghost" href={`${developerHref.webhooks}?add=live`}>
        Add a live endpoint
      </Pill>
    </>
  ) : first ? (
    <>
      <Pill tone="p" icon="plus" href={makeTest}>
        Make a test key
      </Pill>
      <span className="dpd-tip">
        <Icon name="arrow" />
        Start here: it takes a minute
      </span>
    </>
  ) : (
    <>
      <Pill tone="p" href={developerHref.keys}>
        Open API keys
      </Pill>
      <a
        className="dpd-pill ghost"
        href={docs.quickStart}
        target="_blank"
        rel="noreferrer"
      >
        Quick start
        <Icon name="ext" />
        <span className="dpd-sr"> (opens in a new tab)</span>
      </a>
    </>
  );

  return (
    <>
      <Head
        pre={sub}
        chip="Developers"
        big={<Word heading>{mode === 'live' ? 'Live.' : 'Test.'}</Word>}
        say={<Say say={sayFor(mode, liveOpen, overview.steps)} />}
        acts={acts}
      />
      {liveClosed && (
        <LiveClosed
          what="Live keys and live endpoints"
          onTest={() => setMode('test')}
        />
      )}
      <div className="dpd-grid" style={{ marginTop: 10 }}>
        <div className="dpd-g7">
          <Card title="Get started">
            <p className="dpd-status" style={{ margin: '-4px 0 14px' }}>
              {count} of 5 done
            </p>
            <ol className="dpd-steps" aria-label="Getting started">
              {steps.map(([title, line, action], i) => (
                <li
                  key={title}
                  className={done[i] ? 'done' : i === now ? 'now' : ''}
                  aria-current={i === now ? 'step' : undefined}
                >
                  <span className="dpd-lamp" aria-hidden="true">
                    {done[i] && <Icon name="check" />}
                  </span>
                  <div className="dpd-t">
                    <b>
                      {title}
                      {done[i] && <span className="dpd-sr"> (done)</span>}
                    </b>
                    <span>{line}</span>
                    {i === now && action}
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="dpd-g5">
          <Card title="Read the docs">
            <nav className="dpd-docs" aria-label="Developer docs">
              {DOC_LINKS.map(([label, small, href]) => (
                <a key={label} href={href} target="_blank" rel="noreferrer">
                  <span>
                    {label}
                    <small>{small}</small>
                  </span>
                  <Icon name="ext" />
                  <span className="dpd-sr"> (opens in a new tab)</span>
                </a>
              ))}
            </nav>
            <p className="dpd-hint" style={{ marginTop: 12 }}>
              docs.usetipme.xyz · Service status at status.usetipme.xyz
            </p>
          </Card>
          {!overview.oauthApps && (
            <Card title="Coming later">
              <p className="dpd-p">
                Apps that connect to other TipMe accounts come in a later step.
              </p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
