import type { CSSProperties, ReactNode } from 'react';
import { Pill } from '@/components/landing/pill';
import { Sticker } from '@/components/landing/sticker';
import { DASHBOARD_HREF } from '@/lib/landing/member';
import { SiteMeet } from './site-meet';

const USES = [
  [
    'If you work with people,',
    'keep a printed QR on your counter, mirror or car seat, or send your link after a job well done.',
  ],
  [
    'If you stream,',
    'show your QR on screen and pin your link, so viewers can tip you while you’re live.',
  ],
  ['If you post,', 'one link goes in your bio and captions.'],
  [
    'If you hit a milestone,',
    'share it on your page and people can add to the celebration.',
  ],
] as const;

/** The one thing to do here; signed in, CSS shows the dashboard instead (lib/landing/member.ts). */
function Claim({ variant }: { variant: 'ink' | 'white' }) {
  return (
    <>
      <Pill href="/sign-up" variant={variant} className="for-guest">
        Claim your username
      </Pill>
      <Pill
        href={DASHBOARD_HREF}
        variant={variant}
        className="for-member"
        prefetch={false}
      >
        Go to your dashboard
      </Pill>
    </>
  );
}

/** For creators in the home page's look. `terms` is the page's own money line, with the live rate. */
export function SiteCreators({ terms }: { terms: ReactNode }) {
  return (
    <>
      <div className="wrap" id="top">
        <section
          className="st-hero"
          data-scene="base"
          aria-labelledby="creators-title"
        >
          <div className="copy">
            <h1 id="creators-title" className="st-h1 st-h1--big">
              People already want to tip you.
            </h1>
            <p className="lede st-lede">
              Barbers, drivers, streamers, creators: put your link in your bio
              or your QR code on the counter. People tip in a few taps, without
              an account, and you read every note.
            </p>
            <div className="st-acts">
              <Claim variant="ink" />
            </div>
          </div>
          <SiteMeet />
        </section>
      </div>
      <div className="wrap">
        <section
          className="sec st-uses pat"
          data-scene="lilac"
          aria-labelledby="creators-uses-title"
        >
          <h2 id="creators-uses-title" className="h2 rl">
            Made for how you already show up.
          </h2>
          <ul>
            {USES.map(([who, what], i) => (
              <li
                key={who}
                className="rv"
                style={{ '--d': `${i * 0.08}s` } as CSSProperties}
              >
                <strong>{who}</strong> {what}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="wrap">
        <section
          className="biz st-band rs"
          data-scene="base"
          aria-labelledby="creators-band-title"
        >
          <Sticker
            kind="coin"
            style={{ top: -28, right: '7%', '--sr': '12deg' } as CSSProperties}
          />
          <div className="bizcopy">
            <h2 id="creators-band-title" className="h2">
              Your name, your page.
            </h2>
            <p>{terms}</p>
          </div>
          <div className="st-acts">
            <Claim variant="white" />
          </div>
        </section>
      </div>
    </>
  );
}
