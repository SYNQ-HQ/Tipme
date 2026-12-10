'use client';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

/**
 * The hero's example cards (simplified 10 Dec 2026, after the owner's reference of the live hero):
 * three example pages fanned out, Ada to the left, Zainab in front and Tobi to the right, with
 * the QR code tucked under them. Each one bounces on its own beat. They are a picture of what
 * TipMe makes. Only Zainab's card takes a press: her amounts choose, and "Tip" shows a pretend
 * answer for two seconds. Nothing is money and no request is made.
 *
 * The photos, covers and QR are server-rendered and passed in as slots, so this island carries
 * only Zainab's buttons and the fit to the column. Each card is three nested boxes so the
 * transforms never fight: the entrance, the bounce, then the card's own tilt.
 */

/** Zainab sets her own amounts; the keys say them short so ₦1,000,000 fits (owner, 3 Nov 2026). */
const AMOUNTS = [
  { key: '₦100k', full: '₦100,000' },
  { key: '₦500k', full: '₦500,000' },
  { key: '₦1M', full: '₦1,000,000' },
] as const;

const SENT_FOR_MS = 1800;

/** A side card: the same page as Zainab's, drawn only. It holds nothing to press or read out. */
function SideCard({
  side,
  name,
  role,
  cover,
  photo,
  amounts,
}: {
  side: 'ada' | 'tobi';
  name: string;
  role: string;
  cover: ReactNode;
  photo: ReactNode;
  amounts: readonly string[];
}) {
  return (
    <div className={`home-card home-card--side home-card--${side}`}>
      <div className="home-card__cover">{cover}</div>
      <div className="home-card__body">
        <span className="home-avatar">{photo}</span>
        <div>
          <div className="home-card__name">{name}</div>
          <div className="home-card__role">{role}</div>
        </div>
        <div className="home-amounts">
          {amounts.map((amount, index) => (
            <span
              key={amount}
              className="home-amount money"
              data-chosen={index === 1 ? 'true' : undefined}
            >
              {amount}
            </span>
          ))}
        </div>
        <span className="home-tip-pill">
          Tip <span className="money">{amounts[1]}</span>
        </span>
      </div>
    </div>
  );
}

export function HeroCards({
  adaPhoto,
  adaCover,
  zainabPhoto,
  zainabCover,
  tobiPhoto,
  tobiCover,
  qr,
  amounts,
}: {
  adaPhoto: ReactNode;
  adaCover: ReactNode;
  zainabPhoto: ReactNode;
  zainabCover: ReactNode;
  tobiPhoto: ReactNode;
  tobiCover: ReactNode;
  qr: ReactNode;
  /** The standard amounts every Free page shows, written out, for the two side cards. */
  amounts: readonly string[];
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [amount, setAmount] = useState(1);
  const [sent, setSent] = useState(false);
  const sentTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  // Fit the drawing to its column, and tell the CSS (which also sizes the box around it). The
  // drawing's own width is in the CSS (--home-w), narrower on a phone so the cards stay big.
  useEffect(() => {
    const box = stage.current;
    if (!box) return;
    const fit = () => {
      const drawn = Number(getComputedStyle(box).getPropertyValue('--home-w'));
      box.style.setProperty(
        '--home-s',
        String(Math.min(1, box.clientWidth / (drawn || 580))),
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => () => clearTimeout(sentTimer.current), []);

  const tip = () => {
    setSent(true);
    clearTimeout(sentTimer.current);
    sentTimer.current = setTimeout(() => setSent(false), SENT_FOR_MS);
  };

  const chosen = AMOUNTS[amount] ?? AMOUNTS[1];

  return (
    <div className="home-stage" ref={stage}>
      <div className="home-stage__canvas">
        <div className="home-slot home-slot--ada" aria-hidden="true">
          <div className="home-enter" style={{ '--d': '.3s' } as CSSProperties}>
            <div className="home-hop" style={{ animationDelay: '-1.3s' }}>
              <SideCard
                side="ada"
                name="Ada Okafor"
                role="Content creator/Video editor"
                cover={adaCover}
                photo={adaPhoto}
                amounts={amounts}
              />
            </div>
          </div>
        </div>

        <div className="home-slot home-slot--tobi" aria-hidden="true">
          <div className="home-enter" style={{ '--d': '.4s' } as CSSProperties}>
            <div className="home-hop" style={{ animationDelay: '-2.6s' }}>
              <SideCard
                side="tobi"
                name="Tobi"
                role="DJ and producer"
                cover={tobiCover}
                photo={tobiPhoto}
                amounts={amounts}
              />
            </div>
          </div>
        </div>

        {/* Zainab: in front, with amounts that answer a press. */}
        <div className="home-slot home-slot--zainab">
          <div className="home-enter" style={{ '--d': '.2s' } as CSSProperties}>
            <div className="home-hop">
              <div
                className="home-card home-card--zainab"
                role="group"
                aria-label="Zainab’s example tip page. Example only: no payment is made."
              >
                <div className="home-card__cover">{zainabCover}</div>
                <div className="home-card__body">
                  <span className="home-avatar">{zainabPhoto}</span>
                  <div>
                    <div className="home-card__title">
                      <span className="home-card__name">Zainab</span>
                      <span className="home-pro">
                        <svg
                          viewBox="0 0 12 12"
                          width="10"
                          height="10"
                          aria-hidden="true"
                        >
                          <path
                            d="M6 0l1.4 4.6L12 6 7.4 7.4 6 12 4.6 7.4 0 6l4.6-1.4z"
                            fill="currentColor"
                          />
                        </svg>
                        Pro
                      </span>
                    </div>
                    <div className="home-card__role">Streamer</div>
                  </div>
                  <div className="home-amounts">
                    {AMOUNTS.map((option, index) => (
                      <button
                        key={option.key}
                        type="button"
                        className="home-amount money"
                        aria-pressed={index === amount}
                        onClick={() => {
                          setAmount(index);
                          setSent(false);
                        }}
                      >
                        {option.key}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="tm-button tm-button--continue home-tip"
                    onClick={tip}
                  >
                    {sent ? (
                      <>
                        Tip sent
                        <svg
                          viewBox="0 0 16 16"
                          width="16"
                          height="16"
                          aria-hidden="true"
                        >
                          <path
                            d="M3 8.5l3 3 7-7"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </>
                    ) : (
                      <>
                        Tip <span className="money">{chosen.full}</span>
                      </>
                    )}
                  </button>
                  {/* Visual demo only; say so for those who cannot see the pill change. */}
                  <span className="sr-only" role="status">
                    {sent ? 'Example only. No payment was made.' : ''}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* The QR, tucked under the cards to the right. */}
        <div className="home-slot home-slot--qr">
          <div className="home-enter" style={{ '--d': '.6s' } as CSSProperties}>
            <div className="home-hop" style={{ animationDelay: '-0.7s' }}>
              <div
                className="home-card home-card--qr"
                role="img"
                aria-label="Example TipMe QR code"
              >
                {qr}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
