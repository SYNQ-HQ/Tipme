'use client';
import Link from 'next/link';
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { useQr } from '@/app/dashboard/qr/use-qr';
import { artTrouble } from '@/lib/redesign-qr';
import { Heart, type HeartMood } from './heart';

/** The square card: "Scan to tip", the code, the username. The words can be left off. */
export function SquareCard({
  card,
  handle,
  lettered,
  children,
}: {
  card: { card: string; text: string };
  handle: string;
  lettered: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="dr-qrcard"
      data-bare={lettered ? undefined : ''}
      style={
        {
          background: card.card,
          color: card.text,
          '--len': handle.length + 1,
        } as CSSProperties
      }
    >
      {lettered && <p className="dr-qrcard__scan">Scan to tip</p>}
      {children}
      {lettered && <p className="dr-qrcard__name">@{handle}</p>}
    </div>
  );
}

type Model = ReturnType<typeof useQr>;

/** The code itself: a free style's vector, or the picture the server drew for a Pro design. */
export function CodePicture({ model }: { model: Model }) {
  const { design, art, paper, label, previewing, style } = model;
  if (!design)
    return (
      <span
        className="dr-qrcode"
        role="img"
        aria-label={`QR code for ${label}, ${style.name} style`}
        // Built here from the link alone (lib/qr-paper), never from text a person typed.
        dangerouslySetInnerHTML={{ __html: paper.svg }}
      />
    );
  return (
    <span className="dr-qrcode">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private image from the API */}
      <img
        src={art.url ?? undefined}
        alt={
          previewing
            ? `Preview of the ${design.name} design. It doesn’t open your page.`
            : `QR code for ${label}, ${design.name} design`
        }
      />
    </span>
  );
}

function Said({
  mood,
  title,
  words,
  role,
  children,
}: {
  mood: HeartMood;
  title: string;
  words: string;
  role: 'status' | 'alert';
  children?: ReactNode;
}) {
  return (
    <div className="dr-qrwait" role={role}>
      <Heart mood={mood} />
      <p className="dr-lead">{title}</p>
      <p className="dr-soft">{words}</p>
      {children}
    </div>
  );
}

/** While a design is drawn, or when it couldn't be; null once its picture is here. */
export function useCodeWait(model: Model): ReactNode {
  const { design, art, redraw } = model;
  // The refusal being tried again: the heart is busy until a new answer replaces it.
  const [retried, setRetried] = useState<unknown>(null);
  // Never the page's own code while the campaign asked for is still being found.
  if (model.finding)
    return (
      <Said
        mood="busy"
        role="status"
        title="Finding that campaign"
        words="Hold on a moment."
      />
    );
  if (!design || art.ready) return null;
  if (!art.error || art.error === retried)
    return (
      <Said
        mood="busy"
        role="status"
        title={`Drawing ${design.name}`}
        words="Hold on a moment."
      />
    );
  const trouble = artTrouble(art.error.code, art.error.message, design.name);
  return (
    <Said
      mood={trouble.mood}
      role="alert"
      title={trouble.title}
      words={trouble.words}
    >
      {trouble.photo && (
        <Link
          className="dr-btn dr-btn--purple dr-btn--small"
          href="/dashboard/settings#photo"
        >
          {trouble.photo}
        </Link>
      )}
      {trouble.again && (
        <button
          type="button"
          className="dr-btn dr-btn--purple dr-btn--small"
          onClick={() => {
            setRetried(art.error);
            redraw();
          }}
        >
          Try again
        </button>
      )}
    </Said>
  );
}
