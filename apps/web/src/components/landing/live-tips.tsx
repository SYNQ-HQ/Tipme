'use client';
import { useEffect, useRef, useState } from 'react';
import { FEED, FEED_NOTES } from '@/lib/landing/copy';
import { useTmContext } from '@/lib/landing/use-tm-context';
import { FloatingCards } from './floating-cards';
import { PhoneMock } from './phone-mock';
import { Sticker } from './sticker';
import type { CSSProperties } from 'react';

const EVERY_MS = 3200;
const SWAP_MS = 260;

/**
 * "Watch the tips roll in." A phone showing an example tip page, with example cards round it that
 * change as pretend tips arrive every few seconds. Everything here is an example (the caption
 * says so). The feed runs only while the section is on screen and never under reduced motion; the
 * chart bars grow once it first comes into view. Special-date notes are chosen after mount.
 */
export function LiveTips() {
  const [i, setI] = useState(0);
  const [n, setN] = useState(0);
  const [sup, setSup] = useState(1);
  const [swap, setSwap] = useState(false);
  const section = useRef<HTMLElement>(null);

  const special = useTmContext()?.special;
  const notes = special ? FEED_NOTES[special] : FEED_NOTES.default;

  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    let every = 0;
    let after = 0;
    const step = () => {
      setSwap(true);
      after = window.setTimeout(() => {
        setI((p) => (p + 1) % FEED.length);
        setN((p) => p + 1);
        setSup((p) => p + 1);
        setSwap(false);
      }, SWAP_MS);
    };
    const io = new IntersectionObserver(
      (en) => {
        const on = en[0]?.isIntersecting;
        // A class set by hand: the driver also marks this section (.zz), so it is not React's.
        if (on) el.classList.add('go2');
        window.clearInterval(every);
        if (on && !reduced) every = window.setInterval(step, EVERY_MS);
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      window.clearInterval(every);
      window.clearTimeout(after);
      el.classList.remove('go2');
    };
  }, []);

  const [amount, from] = FEED[i] as [string, string];
  return (
    <div className="wrap">
      <section
        className="sec live"
        id="live"
        data-scene="base"
        aria-labelledby="liveH"
        ref={section}
      >
        <div className="livehead">
          <h2 className="h2 rl" id="liveH">
            Watch the tips roll in.
          </h2>
          <p className="small rr">
            Every tip lands with a note, the moment it’s verified. Withdraw
            whenever you like.
          </p>
          <Sticker kind="coin" style={{ '--sr': '10deg' } as CSSProperties} />
        </div>
        <div className="livestage">
          <PhoneMock feed={amount} />
          <FloatingCards
            amount={amount}
            from={from}
            note={notes[n % notes.length] ?? ''}
            supporters={sup}
            swap={swap}
          />
          <div className="livecap">Example activity</div>
        </div>
      </section>
    </div>
  );
}
