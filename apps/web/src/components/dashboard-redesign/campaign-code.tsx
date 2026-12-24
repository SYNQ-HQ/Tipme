'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import { printHref } from '@/lib/poster-qr';
import { saidWords } from '@/lib/redesign-qr';
import { CodePicture, SquareCard } from './qr-card';
import { FullScreen, useQrCard } from './qr-show';

/** A campaign's QR code: My QR's card, in the look saved there, holding this campaign's link. */
export function CampaignCode({
  slug,
  say,
}: {
  slug: string;
  say: (words: string) => void;
}) {
  const model = useQr({ extras: true, only: slug });
  const { card, wait, send } = useQrCard(model);
  const online = useOnline();
  const { profile, previewing, saved } = model;
  useEffect(() => {
    if (saved) say(saidWords(saved));
  }, [saved, say]);
  const off = wait !== null || previewing;
  return (
    <div className="dr-two">
      <section className="dr-panel dr-qr__card" aria-label="Its code">
        <div className="dr-square">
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
        <p className="dr-qr__link">{model.label}</p>
      </section>
      <section className="dr-panel" aria-labelledby="dr-camp-place">
        <h2 id="dr-camp-place">Put it in one place only</h2>
        <p className="dr-soft">
          {previewing
            ? 'This design needs Pro, so its code is only a preview. Pick a free style to use it.'
            : 'Then you know which place its tips came from.'}
        </p>
        {!previewing && (
          <div className="dr-acts dr-camp__acts">
            <button
              type="button"
              className="dr-btn dr-btn--purple"
              disabled={off}
              onClick={() => void model.fullScreen()}
            >
              Show full screen
            </button>
            <button
              type="button"
              className="dr-btn dr-btn--quiet"
              disabled={off || !online}
              onClick={() => void send(true)}
            >
              Save picture
            </button>
            {!off && (
              <Link
                className="dr-btn dr-btn--quiet"
                href={printHref('a6', slug)}
              >
                Print
              </Link>
            )}
          </div>
        )}
        <Link
          className="dr-row dr-row--go dr-camp__look"
          href={`/dashboard/qr?c=${slug}`}
        >
          <span className="dr-row__words">
            <b>Change its look</b>
            <small>In My QR</small>
          </span>
          <NavIcon name="chev" />
        </Link>
      </section>
      <FullScreen model={model} card={card} />
    </div>
  );
}
