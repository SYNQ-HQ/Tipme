'use client';
import Image from 'next/image';
import { Button, Lever, Surface } from '@tipme/ui';
import { ExampleQr } from './example-qr';
import {
  MEET_PLACES,
  TIP_TEXT,
  useMeetPeople,
  type Place,
} from './use-meet-people';

/**
 * The individuals hero's demo: where a creator puts their link, and what happens when someone
 * presses Tip. Everything in it is an example (made-up names, notes and a QR that points at
 * the site), and it never talks to the API. The scene and the slip drop stop under reduced motion.
 */
export function WhereYouMeetPeople() {
  const { place, slips, choose, tip } = useMeetPeople();

  return (
    <Surface material="instrument" className="meet">
      <Lever<Place>
        label="Where you meet people"
        options={MEET_PLACES}
        value={place}
        onChange={choose}
      />
      <div className="meet__stage">
        {place === 'counter' && (
          <div
            className="meet__scene meet__scene--counter"
            data-testid="scene-counter"
          >
            <div className="meet__tent">
              <ExampleQr className="meet__qr" />
              <p>Scan to tip Ada</p>
            </div>
            <div className="meet__counter" aria-hidden="true" />
          </div>
        )}
        {place === 'stream' && (
          <div className="meet__scene meet__screen" data-testid="scene-stream">
            <Image
              src="/covers/waveform.webp"
              alt=""
              fill
              sizes="460px"
              className="meet__screen-img"
            />
            <div className="meet__screen-qr">
              <ExampleQr className="meet__qr meet__qr--small" />
            </div>
            <p className="meet__chat">
              <strong>Pinned in chat</strong>
              <br />
              usetipme.xyz/@ada
            </p>
          </div>
        )}
        {place === 'post' && (
          <div
            className="meet__scene meet__scene--post"
            data-testid="scene-post"
          >
            <div className="meet__post">
              <Image
                src="/portraits/ada.webp"
                alt=""
                width={72}
                height={72}
                className="meet__avatar"
              />
              <p className="meet__post-name">Ada Okafor</p>
              <p className="meet__post-bio">
                Video editor. New edits every Friday.
              </p>
              <span className="tm-well meet__link">usetipme.xyz/@ada</span>
            </div>
          </div>
        )}
      </div>
      <div className="meet__bottom">
        <Button
          type="button"
          variant="continue"
          className="meet__tip"
          onClick={tip}
        >
          Tip <span className="money">{TIP_TEXT}</span>
        </Button>
        <div
          className="meet__tray"
          data-testid="example-tray"
          aria-live="polite"
        >
          <span className="meet__tray-label">Example</span>
          {slips.length === 0 && (
            <p className="meet__hint">
              Press Tip. This is where it lands for Ada.
            </p>
          )}
          {slips.map((slip) => (
            <Surface
              key={slip.id}
              material="paper"
              className="meet__slip"
              data-testid="example-slip"
            >
              <strong>
                <span className="money">{TIP_TEXT}</span>
              </strong>{' '}
              from {slip.who}
              <br />
              {slip.note}
            </Surface>
          ))}
        </div>
      </div>
    </Surface>
  );
}
