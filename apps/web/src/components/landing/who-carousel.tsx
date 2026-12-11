'use client';
import { useRef, type CSSProperties } from 'react';
import { isPinned } from '@/lib/landing/scroll-bus';
import { HandleText } from './handle-text';
import { StyledQr } from './styled-qr';

const QR = 'Placeholder QR code';
const col: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
};
const mini: CSSProperties = {
  width: '100%',
  padding: '10px 0',
  textAlign: 'center',
  background: '#262626',
  borderRadius: 999,
  fontSize: 13,
  fontWeight: 700,
};
const row: CSSProperties = { display: 'flex', justifyContent: 'space-between' };

/**
 * "Put it where people already are": four slides (a barber's chair card, a DJ booth sign, a
 * creator's link page, a waiter's bill), each on a paper prop with a placeholder QR and the
 * visitor's name. On wide screens the driver pins the section and turns scrolling into sideways
 * travel (and Left/Right on the track click the arrows, also the driver's); while it is pinned
 * the arrows scroll the page, otherwise they scroll the track. All QR codes are placeholders.
 */
export function WhoCarousel() {
  const car = useRef<HTMLDivElement>(null);

  const go = (dir: 1 | -1) => {
    const el = car.current;
    const s = el?.querySelector<HTMLElement>('.slide');
    if (!el || !s) return;
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)')
      .matches
      ? 'auto'
      : 'smooth';
    const by = dir * (s.offsetWidth + 10);
    if (isPinned()) window.scrollBy({ top: by, behavior });
    else el.scrollBy({ left: by, behavior });
  };

  return (
    <section
      className="whosec"
      id="who"
      data-scene="purple"
      aria-labelledby="whoH"
    >
      <div className="pin">
        <div className="wrap">
          <div className="sec" style={{ padding: '60px 0' }}>
            <div className="carhead">
              <h2 className="h2 rl" id="whoH">
                Put it where people already are.
              </h2>
              <div className="arrows rr">
                <button
                  type="button"
                  id="prev"
                  aria-label="Previous"
                  onClick={() => go(-1)}
                >
                  ←
                </button>
                <button
                  type="button"
                  id="next"
                  aria-label="Next"
                  onClick={() => go(1)}
                >
                  →
                </button>
              </div>
            </div>
            <div
              className="car"
              id="car"
              ref={car}
              role="group"
              tabIndex={0}
              aria-label="Who TipMe is for"
            >
              <div className="slide">
                <div className="scene" style={{ background: 'var(--card)' }}>
                  <div
                    className="prop paper"
                    style={{
                      ...col,
                      width: '54%',
                      background: '#7A32F9',
                      color: '#fff',
                      borderRadius: 8,
                      padding: '7%',
                      gap: 10,
                      textAlign: 'center',
                    }}
                  >
                    <b style={{ fontSize: 17 }}>Tip your barber</b>
                    <div
                      style={{
                        background: '#fff',
                        borderRadius: 14,
                        padding: '8%',
                        width: '100%',
                      }}
                    >
                      <StyledQr style="dot-t" seed={11} label={QR} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 700 }}>
                      usetipme.xyz/
                      <HandleText kind="h" />
                    </span>
                  </div>
                </div>
                <h3>Barbers and stylists</h3>
                <p>A printed QR by the chair.</p>
              </div>
              <div className="slide">
                <div className="scene" style={{ background: '#0b0b0b' }}>
                  <div
                    className="prop paper"
                    style={{
                      width: '80%',
                      background: '#FFFDF9',
                      color: '#0b0b0b',
                      borderRadius: 6,
                      padding: '6%',
                      display: 'flex',
                      gap: '7%',
                      alignItems: 'center',
                    }}
                  >
                    <div
                      style={{
                        flex: '0 0 44%',
                        background: '#7A32F9',
                        borderRadius: 14,
                        padding: '5%',
                      }}
                    >
                      <div
                        style={{
                          background: '#fff',
                          borderRadius: 8,
                          padding: '6%',
                        }}
                      >
                        <StyledQr style="purple-heart" seed={11} label={QR} />
                      </div>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        minWidth: 0,
                      }}
                    >
                      <b
                        style={{
                          fontSize: 24,
                          lineHeight: 1.05,
                          letterSpacing: '-.03em',
                        }}
                      >
                        Scan to tip the DJ
                      </b>
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color: '#7A32F9',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        <HandleText kind="h" />
                      </span>
                    </div>
                  </div>
                </div>
                <h3>DJs and performers</h3>
                <p>A printed sign at the booth.</p>
              </div>
              <div className="slide">
                <div className="scene pp" style={{ background: '#7A32F9' }}>
                  <div
                    className="prop mini"
                    style={{
                      ...col,
                      width: '46%',
                      aspectRatio: '9/17',
                      background: '#0b0b0b',
                      color: '#fff',
                      borderRadius: 30,
                      padding: '10% 8%',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        background: '#fff',
                        color: '#0b0b0b',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                      }}
                    >
                      <HandleText kind="i" />
                    </div>
                    <b
                      style={{
                        fontSize: 14,
                        maxWidth: '100%',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      <HandleText kind="h" />
                    </b>
                    <span style={mini}>Latest video</span>
                    <span style={mini}>My course</span>
                    <span
                      style={{
                        ...mini,
                        background: '#7A32F9',
                        fontWeight: 800,
                      }}
                    >
                      Tip me
                    </span>
                  </div>
                </div>
                <h3>Streamers and creators</h3>
                <p>
                  One link in your bio. On Pro, arrange your page like a
                  link-in-bio.
                </p>
              </div>
              <div className="slide">
                <div className="scene" style={{ background: 'var(--card)' }}>
                  <div
                    className="prop paper receipt"
                    style={{
                      width: '52%',
                      background: '#fbfaf6',
                      color: '#0b0b0b',
                      borderRadius: '3px 3px 0 0',
                      padding: '8%',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      fontSize: 13,
                      fontWeight: 700,
                      fontFamily: "ui-monospace,'Courier New',monospace",
                    }}
                  >
                    <b style={{ fontSize: 15 }}>Table 7</b>
                    <div style={row}>
                      <span>Jollof rice</span>
                      <span className="money">₦4,500</span>
                    </div>
                    <div style={row}>
                      <span>Grilled fish</span>
                      <span className="money">₦9,000</span>
                    </div>
                    <div
                      style={{
                        borderTop: '2px dashed #0b0b0b',
                        margin: '4px 0',
                      }}
                    ></div>
                    <b style={{ textAlign: 'center', fontSize: 13 }}>
                      Tip your waiter
                    </b>
                    <div
                      style={{
                        width: '62%',
                        alignSelf: 'center',
                        background: '#7A32F9',
                        borderRadius: 10,
                        padding: '6%',
                      }}
                    >
                      <div
                        style={{
                          background: '#fff',
                          borderRadius: 6,
                          padding: '6%',
                        }}
                      >
                        <StyledQr style="diamond" seed={11} label={QR} />
                      </div>
                    </div>
                  </div>
                </div>
                <h3>Waiters and hotel staff</h3>
                <p>At the bottom of the bill.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
