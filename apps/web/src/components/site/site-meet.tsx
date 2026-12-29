'use client';
import Image from 'next/image';
import { ExampleQr } from '@/components/marketing/example-qr';
import {
  MEET_PLACES,
  TIP_TEXT,
  useMeetPeople,
} from '@/components/marketing/use-meet-people';

/**
 * Where a creator puts their link, and what happens when someone presses Tip. Everything in it is an
 * example (made-up names and notes, a QR that points at the site), says so, and never asks the API.
 */
export function SiteMeet() {
  const { place, slips, choose, tip } = useMeetPeople();
  return (
    <div className="st-meet rs">
      <div className="st-tabs" role="group" aria-label="Where you meet people">
        {MEET_PLACES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={place === value}
            onClick={() => choose(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={`st-scene st-scene--${place}`}>
        {place === 'counter' && (
          <div className="paper st-scene__tent" data-testid="scene-counter">
            <ExampleQr />
            <p>Scan to tip Ada</p>
          </div>
        )}
        {place === 'stream' && (
          <div className="st-scene__screen" data-testid="scene-stream">
            <Image
              src="/covers/waveform.webp"
              alt=""
              fill
              sizes="(max-width: 860px) 92vw, 560px"
            />
            <span className="st-scene__qr">
              <ExampleQr />
            </span>
            <p>
              <b>Pinned in chat</b> usetipme.xyz/@ada
            </p>
          </div>
        )}
        {place === 'post' && (
          <div className="st-scene__post" data-testid="scene-post">
            <Image src="/portraits/ada.webp" alt="" width={88} height={88} />
            <b>Ada Okafor</b>
            <span>Video editor. New edits every Friday.</span>
            <span className="st-scene__link">usetipme.xyz/@ada</span>
          </div>
        )}
      </div>
      <div className="st-meet__end">
        <button type="button" className="pill pill-purple" onClick={tip}>
          {/* One element: the pill is a flex box, which drops the space between two. */}
          <span>
            Tip <span className="money">{TIP_TEXT}</span>
          </span>
        </button>
        <div
          className="st-meet__notes"
          data-testid="example-tray"
          aria-live="polite"
        >
          <span className="st-meet__tag">Example</span>
          {slips.length === 0 && (
            <p>Press Tip. This is where it lands for Ada.</p>
          )}
          {slips.map((slip) => (
            <p
              key={slip.id}
              className="st-meet__note"
              data-testid="example-slip"
            >
              <b className="money">{TIP_TEXT}</b> from {slip.who}
              <q>{slip.note}</q>
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
