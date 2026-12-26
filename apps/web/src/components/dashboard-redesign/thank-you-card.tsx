'use client';
import { useEffect, useRef, useState } from 'react';
import type { MyProfile } from '@tipme/contracts';
import type { WeekNote } from '@/components/dashboard/week-notes';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { usePaymentMode } from '@/components/payment-mode-context';
import { track } from '@/lib/analytics';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { countAt, countsOneByOne, thankYous } from '@/lib/redesign-lookback';
import { Heart, SqueezedHeart } from './heart';
import { sendThankYouPicture } from './thank-you-picture';

const reducedMotion = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The heart counting a week's or a month's thank-yous: each new one is a squeeze up to five, and one
 * long squeeze while more climb. Then a tap hands over another note. With none it looks puzzled.
 */
export function ThankYouCard({
  count,
  when,
  none,
  notes,
  profile,
  file,
  title,
}: {
  count: number;
  /** "in one week", "in November". */
  when: string;
  none: string;
  /** Null while they are read. */
  notes: readonly WeekNote[] | null;
  profile: MyProfile;
  /** The picture's file name. */
  file: string;
  /** What the phone's share sheet calls it. */
  title: string;
}) {
  const suffix = paymentModeCopy(usePaymentMode()).weekCardSuffix;
  const link = `${location.host}/@${profile.handle}${suffix}`;
  return (
    <section className="dr-panel dr-thanks" aria-label="Your thank-yous">
      {count > 0 ? (
        <Counted
          key={`${file}-${count}`}
          {...{ count, when, notes, link, file, title }}
        />
      ) : (
        <NoneYet
          none={none}
          link={link}
          live={profile.pageState === 'live' && !profile.suspended}
        />
      )}
    </section>
  );
}

function Counted({
  count,
  when,
  notes,
  link,
  file,
  title,
}: {
  count: number;
  when: string;
  notes: readonly WeekNote[] | null;
  link: string;
  file: string;
  title: string;
}) {
  // Drawn only in the browser (dashboard-shell), so this reads no server value.
  const [still] = useState(reducedMotion);
  const [shown, setShown] = useState(still ? count : 0);
  const [done, setDone] = useState(still);
  const [shut, setShut] = useState(still);
  const [beat, setBeat] = useState(0);
  const [at, setAt] = useState(0);
  const [said, setSaid] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const opens = useRef(0);

  /** Shuts the eyes in one squeeze, and opens them after `ms`. */
  const squeeze = (ms: number) => {
    window.clearTimeout(opens.current);
    setShut(true);
    setBeat((n) => n + 1);
    if (!still) opens.current = window.setTimeout(() => setShut(false), ms);
  };

  useEffect(() => {
    if (still) return;
    let frame = 0;
    let from: number | null = null;
    let last = 0;
    const one = countsOneByOne(count);
    const run = (now: number) => {
      from ??= now;
      const next = countAt(count, now - from);
      if (next.shown !== last) {
        if (one || last === 0) {
          window.clearTimeout(opens.current);
          setShut(true);
          setBeat((n) => n + 1);
          // Few: open again before the next. Many: held shut until the number stops.
          if (one) opens.current = window.setTimeout(() => setShut(false), 380);
        }
        last = next.shown;
        setShown(next.shown);
      }
      if (!next.done) {
        frame = requestAnimationFrame(run);
        return;
      }
      window.clearTimeout(opens.current);
      setShut(true);
      if (!one) setBeat((n) => n + 1);
      opens.current = window.setTimeout(() => setShut(false), 1600);
      setDone(true);
    };
    const start = window.setTimeout(() => {
      frame = requestAnimationFrame(run);
    }, 600);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(opens.current);
      cancelAnimationFrame(frame);
    };
  }, [count, still]);

  // A blink now and then once it has counted.
  useEffect(() => {
    if (still || !done) return;
    let next = 0;
    let open = 0;
    const blink = () => {
      if (!document.hidden) {
        setShut(true);
        open = window.setTimeout(() => setShut(false), 150);
      }
      next = window.setTimeout(blink, 2600 + Math.random() * 2600);
    };
    next = window.setTimeout(blink, 3400);
    return () => {
      window.clearTimeout(next);
      window.clearTimeout(open);
    };
  }, [done, still, beat]);

  const list = notes ?? [];
  const note = list[at % Math.max(1, list.length)];
  const several = list.length > 1;
  const send = async (save: boolean) => {
    if (busy) return;
    setBusy(true);
    setStatus('');
    if (!save) track('report_shared', { surface: 'report' });
    const result = await sendThankYouPicture({
      words: thankYous(count, when),
      link,
      file,
      title,
      save,
    });
    setBusy(false);
    setStatus(
      result === 'failed'
        ? 'We couldn’t make the picture. Please try again.'
        : result === 'saved'
          ? 'Picture saved'
          : '',
    );
  };
  return (
    <>
      {note && (
        <figure key={note.tipId} className="dr-thanks__note">
          <blockquote>{note.note}</blockquote>
          <figcaption>{note.who}</figcaption>
        </figure>
      )}
      <button
        type="button"
        className="dr-thanks__heart"
        onClick={() => {
          if (!done) return;
          squeeze(900);
          if (!several) return;
          const next = (at + 1) % list.length;
          setAt(next);
          const other = list[next];
          if (other) setSaid(`${other.note} From ${other.who}`);
        }}
      >
        <SqueezedHeart shut={shut} beat={beat} />
        <b aria-hidden="true">{thankYous(shown, when)}</b>
        <span className="sr-only">
          {thankYous(count, when)}.{' '}
          {several ? 'Show another note' : 'Squeeze the heart'}
        </span>
        <small aria-hidden="true">{link}</small>
      </button>
      <p className="sr-only" role="status">
        {said}
      </p>
      <p className="dr-soft">
        {several && 'Tap the heart to read another note. '}
        The picture shows only the count and your link, never notes or amounts.
      </p>
      <div className="dr-acts dr-acts--middle">
        <button
          type="button"
          className="dr-btn dr-btn--purple"
          aria-busy={busy}
          onClick={() => void send(false)}
        >
          Share picture
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet"
          aria-busy={busy}
          onClick={() => void send(true)}
        >
          Save picture
        </button>
      </div>
      <p className="dr-soft dr-thanks__status" role="status">
        {status}
      </p>
    </>
  );
}

function NoneYet({
  none,
  link,
  live,
}: {
  none: string;
  link: string;
  live: boolean;
}) {
  const { share, shared } = useShareLink();
  return (
    <>
      <div className="dr-thanks__heart">
        <Heart mood="wonder" />
        <b>{none}</b>
        <small>{link}</small>
      </div>
      <p className="dr-soft">
        Your thank-yous are counted here as they arrive.
      </p>
      {/* A page nobody can tip on is never asked to share its link. */}
      {live && (
        <div className="dr-acts dr-acts--middle">
          <button
            type="button"
            className="dr-btn dr-btn--purple"
            onClick={() => void share()}
          >
            Share my link
          </button>
        </div>
      )}
      <p className="dr-soft dr-thanks__status" role="status">
        {shared}
      </p>
    </>
  );
}
