import type { CSSProperties } from 'react';

const BARS = [30, 55, 40, 75, 50, 100, 65];

const at = (s: Record<string, string>) => s as CSSProperties;

/**
 * The six example cards floating round the phone: the latest tip, a dollar tip, a supporter's
 * note, a withdrawal, the supporter count and a "Pro insight" chart. All examples (the live-tips
 * section labels them "Example activity"). The reveal and parallax classes and data-par are the
 * driver's, so every className here is static; only the feed card's text changes.
 */
export function FloatingCards({
  amount,
  from,
  note,
  supporters,
  swap,
}: {
  amount: string;
  from: string;
  note: string;
  supporters: number;
  swap: boolean;
}) {
  return (
    <>
      <div
        className="fc rl"
        data-par="0.16"
        style={at({ left: '3%', top: '6%', '--fd': '-1s' })}
      >
        <div className="ic">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#fff"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </div>
        <div className={swap ? 'tick swap' : 'tick'} id="feed">
          <b id="feedAmt">
            <span className="money">{amount}</span> tip received
          </b>
          <small id="feedFrom">{from} · just now</small>
        </div>
      </div>
      <div
        className="fc usd rl"
        data-par="-0.1"
        style={at({ left: '12%', top: '40%', '--fd': '-3s' })}
      >
        <div className="ic" style={{ background: '#0b0b0b' }}>
          <span className="money">$</span>
        </div>
        <div>
          <b>
            <span className="money">$10</span> from London
          </b>
          <small>Paid in their currency</small>
        </div>
      </div>
      <div
        className="fc note2 rl"
        data-par="0.24"
        style={at({ left: '0', top: '66%', '--fd': '-2s' })}
      >
        <small>A note from a supporter</small>
        <q id="feedNote">{note}</q>
      </div>
      <div
        className="fc rr"
        data-par="-0.18"
        style={at({ right: '3%', top: '10%', '--fd': '-4s' })}
      >
        <div className="ic" style={{ background: '#E8E5DF', color: '#0b0b0b' }}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 10l9-6 9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18" />
          </svg>
        </div>
        <div>
          <b>Withdrawn to your bank</b>
          <small>
            <span className="money">₦4,750</span> · usually within about 30 min
          </small>
        </div>
      </div>
      <div
        className="fc badge rr"
        data-par="0.12"
        style={at({ right: '16%', top: '44%', '--fd': '-2.5s' })}
      >
        <div className="ic">
          <svg width="16" height="15" viewBox="0 0 32 30" aria-hidden="true">
            <path
              fill="currentColor"
              d="M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z"
            />
          </svg>
        </div>
        <b id="supCount">
          +{supporters} {supporters === 1 ? 'supporter' : 'supporters'}
        </b>
      </div>
      <div
        className="fc chart rr"
        data-par="-0.08"
        style={at({ right: '0', top: '64%', '--fd': '-5s' })}
      >
        <div className="charthead">
          <b>This week</b>
          <span className="protag">Pro insight</span>
        </div>
        <div className="bars" aria-hidden="true">
          {BARS.map((h, i) => (
            <i
              key={i}
              className={h === 100 ? 'hi' : undefined}
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
        <small>Busiest day: Saturday</small>
      </div>
    </>
  );
}
