'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRef } from 'react';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { developerHref } from '@/lib/developers/developer-paths';
import { useDeveloperOpen } from '@/lib/developers/use-developer-open';
import { printHref } from '@/lib/poster-qr';
import { PRO } from '@/lib/dashboard-nav';
import { saidWords } from '@/lib/redesign-qr';
import { CodePicture, SquareCard } from './qr-card';
import { QrOptions } from './qr-options';
import { PinnedCode } from './qr-pin';
import { FullScreen, useQrCard } from './qr-show';
import { Toast } from './toast';

/**
 * The redesigned My QR (approved on the review board, 24 Dec 2026): one square card, everywhere the
 * same. Drawing only: the code, the designs and every save are useQr(), which today's My QR calls
 * too, so the address in the code is the same. ?c= opens it on one campaign's code.
 */
export function RedesignQr() {
  const from = useSearchParams().get('c') ?? '';
  // Another campaign's QR is another visit: its link is the one chosen first.
  return <MyQr key={from} start={from} />;
}

function MyQr({ start }: { start: string }) {
  const model = useQr({ extras: true, start });
  const { profile, design, previewing, saved, setSaved, target } = model;
  const developers = useDeveloperOpen();
  const { look, colour, card, wait, send, copy } = useQrCard(model);
  const whole = useRef<HTMLElement>(null);
  const square = useRef<HTMLDivElement>(null);

  return (
    <>
      <div className="dr-title">
        <h1>My QR</h1>
      </div>
      <div className="dr-two dr-qr">
        <QrOptions
          model={model}
          cardColour={colour}
          dark={look === 'dark' && model.cardColour === null}
        />
        <div className="dr-qr__side">
          <section
            ref={whole}
            className="dr-panel dr-qr__card"
            aria-label="Your code"
            tabIndex={-1}
          >
            <div ref={square} className="dr-square">
              {wait ?? (
                <SquareCard
                  card={card}
                  handle={profile.handle}
                  lettered={model.lettered}
                >
                  <CodePicture model={model} />
                </SquareCard>
              )}
            </div>
            {previewing && design ? (
              <>
                <h2>{design.name} is a Pro design</h2>
                <p className="dr-soft">
                  This is a preview. It doesn’t open your page, so don’t print
                  it.
                </p>
                <Link className="dr-btn dr-btn--purple dr-btn--full" href={PRO}>
                  Upgrade to use it
                </Link>
                <button
                  type="button"
                  className="dr-btn dr-btn--quiet dr-btn--full"
                  onClick={() => {
                    model.setLooking(null);
                    setSaved('');
                    // Focus goes to the style in use, so it is never lost with this panel.
                    requestAnimationFrame(() =>
                      document
                        .getElementById(`${model.id}-${model.current}`)
                        ?.focus(),
                    );
                  }}
                >
                  Use a free style
                </button>
              </>
            ) : (
              <>
                <p className="dr-qr__link">{model.label}</p>
                <button
                  type="button"
                  className="dr-btn dr-btn--purple dr-btn--full"
                  disabled={wait !== null}
                  onClick={() => void model.fullScreen()}
                >
                  <svg className="dps-i" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                  </svg>
                  Show full screen
                </button>
                <div className="dr-acts dr-acts--middle">
                  <button
                    type="button"
                    className="dr-btn dr-btn--quiet dr-btn--small"
                    disabled={wait !== null}
                    onClick={() => void send(false)}
                  >
                    Share
                  </button>
                  <button
                    type="button"
                    className="dr-btn dr-btn--quiet dr-btn--small"
                    disabled={wait !== null}
                    onClick={() => void send(true)}
                  >
                    Save picture
                  </button>
                  {wait === null && (
                    <Link
                      className="dr-btn dr-btn--quiet dr-btn--small"
                      href={printHref('a6', target)}
                    >
                      Print
                    </Link>
                  )}
                  <button
                    type="button"
                    className="dr-btn dr-btn--quiet dr-btn--small"
                    onClick={() => void copy()}
                  >
                    Copy link
                  </button>
                </div>
              </>
            )}
          </section>
          {(!design || developers) && (
            <section className="dr-panel dr-qr__more" aria-label="More ways">
              {!design && (
                <button
                  type="button"
                  className="dr-row dr-row--go"
                  onClick={() => {
                    model.downloadSvg();
                    setSaved('File saved');
                  }}
                >
                  <span className="dr-row__words">
                    <b>File for a print shop</b>
                    <small>SVG, stays sharp at any size</small>
                  </span>
                  <NavIcon name="down" />
                </button>
              )}
              {developers && (
                <Link
                  className="dr-row dr-row--go"
                  href={`${developerHref.button}?from=qr&tab=qr`}
                >
                  <span className="dr-row__words">
                    <b>Tip button for your website</b>
                  </span>
                  <NavIcon name="chev" />
                </Link>
              )}
            </section>
          )}
        </div>
      </div>
      <PinnedCode model={model} card={card} square={square} whole={whole} />
      <FullScreen model={model} card={card} />
      <Toast text={saidWords(saved)} />
    </>
  );
}
