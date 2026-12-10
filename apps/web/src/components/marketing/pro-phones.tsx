'use client';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { ProBadge } from '@tipme/ui';

/**
 * The /pro hero's picture (10 Dec 2026, owner's mobile sketches): three example pages on Pro, in
 * phones, fanned out and bouncing. Each shows only what the Pro list says Pro adds: the Pro badge,
 * a cover, up to 8 links with one featured (the featured words are the site's own, from
 * social-links.ts), and the person's own tip amounts. Ada, Zainab and Tobi are TipMe's own example
 * people; no address is printed. Only Zainab's phone, in front, takes a press: her amounts choose,
 * and her Tip key shows a pretend "Tip sent". The side phones are drawings, hidden from assistive
 * technology.
 */

type Page = {
  who: 'ada' | 'zainab' | 'tobi';
  name: string;
  role: string;
  cover: string;
  /** Site letters for the row of link keys (as link-badge.tsx draws them). */
  keys: readonly string[];
  featured: string;
  links: readonly string[];
  amounts: readonly string[];
};

const PAGES: Record<Page['who'], Page> = {
  ada: {
    who: 'ada',
    name: 'Ada Okafor',
    role: 'Video editor',
    cover: '/covers/sunburst.webp',
    keys: ['YT', 'IG', 'TT', 'in', 'Web'],
    featured: 'Watch me on YouTube',
    links: ['Instagram', 'My website'],
    amounts: ['₦2k', '₦5k', '₦20k'],
  },
  zainab: {
    who: 'zainab',
    name: 'Zainab',
    role: 'Streamer',
    cover: '/illustrations/zainab-sunlit-wall.webp',
    keys: ['TW', 'TT', 'IG', 'X', 'YT', 'TG'],
    featured: 'Watch me live on Twitch',
    links: ['TikTok', 'Telegram'],
    amounts: [],
  },
  tobi: {
    who: 'tobi',
    name: 'Tobi',
    role: 'DJ and producer',
    cover: '/covers/waveform.webp',
    keys: ['AM', 'SC', 'IG', 'X'],
    featured: 'Listen on Audiomack',
    links: ['SoundCloud', 'Instagram'],
    amounts: ['₦1k', '₦5k', '₦10k'],
  },
};

function Chevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m9 6 6 6-6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The top of a page: its cover, photo, name with the Pro badge, what they do, and their links. */
function Top({ page, eager }: { page: Page; eager: boolean }) {
  return (
    <>
      <div className="pp-cover">
        <Image
          src={page.cover}
          alt=""
          fill
          sizes="280px"
          className="pp-img"
          {...(eager ? { loading: 'eager' as const } : {})}
        />
      </div>
      <div className="pp-photo">
        <Image
          src={`/portraits/${page.who}.webp`}
          alt=""
          width={80}
          height={80}
          sizes="72px"
          className="pp-img"
          {...(eager ? { loading: 'eager' as const } : {})}
        />
      </div>
      <div className="pp-name">
        <span>{page.name}</span>
        <ProBadge aria-hidden="true" />
      </div>
      <span className="pp-role">{page.role}</span>
      <span className="pp-keys" aria-hidden="true">
        {page.keys.map((key) => (
          <i key={key}>{key}</i>
        ))}
      </span>
      <span className="pp-link pp-link--featured" aria-hidden="true">
        {page.featured}
        <Chevron />
      </span>
      {page.links.map((link) => (
        <span key={link} className="pp-link" aria-hidden="true">
          {link}
          <Chevron />
        </span>
      ))}
    </>
  );
}

/** A side phone: a drawing of the same kind of page. Nothing to press or read out. */
function SidePhone({ page }: { page: Page }) {
  return (
    <div className="pp-phone" aria-hidden="true">
      <div className="pp-screen">
        <Top page={page} eager={false} />
        <span className="pp-amounts">
          {page.amounts.map((amount, i) => (
            <span
              key={amount}
              className="pp-amount"
              data-on={i === 1 || undefined}
            >
              {amount}
            </span>
          ))}
        </span>
        <span className="pp-tip">Tip {page.name.split(' ')[0]}</span>
      </div>
    </div>
  );
}

export function ProPhones({ own }: { own: readonly string[] }) {
  const zainab = PAGES.zainab;
  const [chosen, setChosen] = useState(1);
  const [sent, setSent] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const tip = () => {
    setSent(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSent(false), 1800);
  };

  return (
    <div className="pp-stage">
      <div className="pp-slot pp-slot--ada">
        <div className="pp-hop">
          <SidePhone page={PAGES.ada} />
        </div>
      </div>
      <div className="pp-slot pp-slot--tobi">
        <div className="pp-hop">
          <SidePhone page={PAGES.tobi} />
        </div>
      </div>
      <div className="pp-slot pp-slot--zainab">
        <div className="pp-hop">
          <div
            className="pp-phone"
            role="group"
            aria-label="Zainab’s example page on Pro. Example only: no payment is made."
          >
            <div className="pp-screen">
              <Top page={zainab} eager />
              <div className="pp-amounts">
                {own.map((amount, i) => (
                  <button
                    key={amount}
                    type="button"
                    className="pp-amount"
                    aria-pressed={chosen === i}
                    data-on={chosen === i || undefined}
                    onClick={() => setChosen(i)}
                  >
                    {amount}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="tm-button tm-button--continue pp-tip"
                onClick={tip}
              >
                {sent ? 'Tip sent' : `Tip ${own[chosen]}`}
              </button>
              <span className="sr-only" role="status">
                {sent ? 'Example tip sent. No payment was made.' : ''}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
