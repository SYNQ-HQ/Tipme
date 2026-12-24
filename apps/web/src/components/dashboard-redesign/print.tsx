'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  QR_FORMATS,
  QR_TENT_FORMAT,
  QrFormat,
  type QrFormatId,
} from '@/app/dashboard/qr/formats/formats';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { trackOwnPage } from '@/lib/analytics';
import { PLAN_HREF } from '@/lib/pro-buy';
import { cutWords, FREE_SHAPES, paperSize } from '@/lib/redesign-qr';
import { Pair } from './parts';
import { CodePicture, SquareCard, useCodeWait } from './qr-card';

/** Print is sharper than the screen's 1024. */
const ART_SIZE = 1400;

/**
 * The redesigned Print (approved on the review board, 24 Dec 2026): a shape, a preview, print. The
 * code is useQr()'s, as on My QR; ?size= and ?c= are the addresses My QR and Campaigns link to. What
 * prints is .dr-paper alone, at its real size (dashboard-redesign-print.css).
 */
export function RedesignPrint() {
  const query = useSearchParams();
  const start = query.get('c') ?? '';
  const size = query.get('size') ?? '';
  // Next keeps a page you left hidden in the document: draw nothing behind another screen.
  if ((usePathname() ?? '').replace(/\/$/, '') !== '/dashboard/qr/print')
    return null;
  return <Print key={`${start} ${size}`} start={start} size={size} />;
}

function Print({ start, size }: { start: string; size: string }) {
  const model = useQr({ extras: true, start, artSize: ART_SIZE });
  const { profile, design, art, paper, label, target, previewing } = model;
  const wait = useCodeWait(model);
  const [picked, setPicked] = useState<string | null>(null);
  const shapes: readonly { id: string; name: string }[] = design
    ? [...QR_FORMATS, QR_TENT_FORMAT]
    : FREE_SHAPES;
  const asked = picked ?? size;
  const shape = shapes.some((s) => s.id === asked) ? asked : shapes[0]!.id;
  const styleHref = `/dashboard/qr${target ? `?c=${target}` : ''}`;
  const top = (
    <>
      <Link className="dr-back" href={styleHref}>
        <NavIcon name="chev" />
        My QR
      </Link>
      <div className="dr-title">
        <h1>Print your code</h1>
      </div>
    </>
  );
  if (previewing && !wait)
    return (
      <>
        {top}
        <section className="dr-card">
          <p className="dr-lead">This design needs Pro</p>
          <p className="dr-quiet">
            Your page is on Free now, so this design is only a preview and its
            code doesn’t open your page. Pick a free style to print.
          </p>
          <div className="dr-acts">
            <Link
              className="dr-btn dr-btn--white dr-btn--small"
              href={styleHref}
            >
              Pick a free style
            </Link>
            <Link className="dr-btn dr-btn--small" href={PLAN_HREF}>
              See Pro
            </Link>
          </div>
        </section>
      </>
    );
  return (
    <>
      {top}
      <div className="dr-two dr-print">
        <section className="dr-panel" aria-labelledby="dr-print-what">
          <h2 id="dr-print-what">What are you printing?</h2>
          <div className="dr-seg" role="group" aria-label="Shape">
            {shapes.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={shape === s.id}
                onClick={() => setPicked(s.id)}
              >
                {s.name}
              </button>
            ))}
          </div>
          <dl className="dr-print__facts">
            <Pair label="Prints on">{paperSize(shape)}</Pair>
            <Pair label="Opens">{label}</Pair>
          </dl>
          <p className="dr-soft">{cutWords(shape)}</p>
          {model.notFound && (
            <p className="dr-slip" role="status">
              We couldn’t find that campaign, so this code opens your page.
            </p>
          )}
          <button
            type="button"
            className="dr-btn dr-btn--purple dr-btn--full"
            disabled={wait !== null}
            onClick={() => {
              trackOwnPage('qr_printed', {
                handle: profile.handle,
                surface: 'qr',
              });
              window.print();
            }}
          >
            <NavIcon name="print" />
            Print
          </button>
          <Link className="dr-btn dr-btn--quiet dr-btn--full" href={styleHref}>
            Change the style
          </Link>
        </section>
        <section className="dr-panel" aria-label="Preview">
          <div className="dr-square">
            {wait ?? (
              <div
                className="dr-paper"
                data-shape={shape}
                data-pro={design ? '' : undefined}
              >
                {design && art.url ? (
                  <QrFormat
                    format={shape as QrFormatId}
                    src={art.url}
                    name={profile.displayName}
                    role={profile.role}
                    label={label}
                  />
                ) : (
                  <div className="dr-paper__free">
                    {/* Paper is white until a card colour is picked, in the dark look too. */}
                    <SquareCard
                      card={paper.card}
                      handle={profile.handle}
                      lettered={model.lettered}
                    >
                      <CodePicture model={model} />
                    </SquareCard>
                    {model.lettered && <p>{label}</p>}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
