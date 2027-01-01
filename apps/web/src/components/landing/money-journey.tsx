import type { CSSProperties } from 'react';
import { WITHDRAWAL_LINE } from '@/lib/landing/copy';
import {
  BANKED,
  COIN_STARTS,
  COIN_TRIP,
  keyed,
  LEAVES,
  LOOP,
  timed,
} from '@/lib/landing/journey';
import { JourneyMascot } from './journey-mascot';
import { Sticker } from './sticker';

const CHECK = 'M5 12.5l4.5 4.5L19 7.5';
const PURPLE = '#7A32F9';
const INK = '#0b0b0b';

// The sources, top to bottom (desktop) and left to right (phone). Onchain and Lagos are the
// purple pills. Only the tag and its coin: nothing here says how onchain tips work.
const DESK = [
  { label: 'Onchain · ₿', sym: '₿', y: 40, purple: true },
  { label: 'London · £', sym: '£', y: 120, purple: false },
  { label: 'New York · $', sym: '$', y: 200, purple: false },
  { label: 'Berlin · €', sym: '€', y: 280, purple: false },
  { label: 'Lagos · ₦', sym: '₦', y: 360, purple: true },
];
const MOB = [
  { label: 'Onchain', sym: '₿', x: 35, purple: true },
  { label: 'London', sym: '£', x: 107.5, purple: false },
  { label: 'New York', sym: '$', x: 180, purple: false },
  { label: 'Berlin', sym: '€', x: 252.5, purple: false },
  { label: 'Lagos', sym: '₦', x: 325, purple: true },
];

// Seen only while it travels: a coin that hasn't set off would sit on its label.
const seen = (from: number, to: number) =>
  keyed([
    [0, 0],
    ...(from > 0 ? [[from, 0] as const] : []),
    [from + 0.15, 1],
    [to, 1],
    [to + 0.05, 0],
    [LOOP, 0],
  ]);
// It waits, travels and waits. Never the same moment twice, so the times always climb.
const trip = (from: number, to: number) => ({
  ...timed(0, Math.max(from, 0.001), to, LOOP),
  keyPoints: '0;0;1;1',
});
const pulse = (rest: number, full: number) =>
  keyed([
    [0, rest],
    [BANKED, rest],
    [BANKED + 0.18, full],
    [BANKED + 0.5, rest],
    [LOOP, rest],
  ]);

/** A coin that rides a source's dotted path into the mascot. */
function Traveller({
  sym,
  purple,
  r,
  ty,
  path,
  start,
}: {
  sym: string;
  purple: boolean;
  r: number;
  ty: number;
  path: string;
  start: number;
}) {
  const lands = start + COIN_TRIP;
  return (
    <g opacity="0">
      <animate attributeName="opacity" {...seen(start, lands)}></animate>
      <circle
        r={r}
        fill={purple ? PURPLE : '#ffffff'}
        {...(purple ? { stroke: '#ffffff', strokeWidth: 2 } : {})}
      ></circle>
      <text y={ty} fill={purple ? '#ffffff' : INK}>
        {sym}
      </text>
      <animateMotion
        calcMode="spline"
        keySplines="0 0 1 1;.35 0 .6 1;0 0 1 1"
        {...trip(start, lands)}
      >
        <mpath href={path}></mpath>
      </animateMotion>
    </g>
  );
}

/**
 * The ink "money journey": supporters in four currencies flow into one TipMe balance, then to
 * your bank. The pictures are illustrations (labelled as such); the driver pauses their SVG
 * animations off-screen and under reduced motion. Never says which currency creators receive.
 */
export function MoneyJourney() {
  return (
    <div className="wrap">
      <section
        className="journey rs"
        id="journey"
        data-scene="ink"
        aria-labelledby="jH"
      >
        <Sticker
          kind="coin"
          symbol="$"
          style={{ top: -34, right: '7%', '--sr': '12deg' } as CSSProperties}
        />
        <h2 className="h2" id="jH">
          Tipped from anywhere. Withdrawn at home.
        </h2>
        <p>
          Supporters pay in their own currency, wherever they are. You see every
          tip and note in one place, and withdraw to your bank.
        </p>
        <svg
          className="jdesk"
          id="jsvg"
          viewBox="0 0 1000 400"
          role="img"
          aria-label="Illustration: lines from Onchain · ₿, London · £, New York · $, Berlin · € and Lagos · ₦ lead into the TipMe heart, then on to Your bank."
        >
          <defs>
            {DESK.map((src, i) => (
              <path
                key={src.label}
                id={`p${i}`}
                d={`M190 ${src.y} C 360 ${src.y}, 440 200, 600 200`}
              ></path>
            ))}
            <path id="p5" d="M600 200 L 790 200"></path>
          </defs>
          <g
            fill="none"
            stroke="rgba(255,255,255,.22)"
            strokeWidth="2"
            strokeDasharray="4 8"
          >
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <use key={i} href={`#p${i}`}></use>
            ))}
          </g>
          <g className="jt" fontSize="17">
            {DESK.map((src) => (
              <g key={src.label}>
                <rect
                  x="20"
                  y={src.y - 22}
                  width="170"
                  height="44"
                  rx="22"
                  fill={src.purple ? PURPLE : '#ffffff'}
                ></rect>
                <text
                  x="105"
                  y={src.y + 6}
                  textAnchor="middle"
                  fill={src.purple ? '#ffffff' : INK}
                >
                  {src.label}
                </text>
              </g>
            ))}
          </g>
          <g className="jt" fontSize="18" fontWeight="800" textAnchor="middle">
            {DESK.map((src, i) => (
              <Traveller
                key={src.label}
                sym={src.sym}
                purple={src.purple}
                r={19}
                ty={6}
                path={`#p${i}`}
                start={COIN_STARTS[i] ?? 0}
              />
            ))}
            <g opacity="0">
              <animate
                attributeName="opacity"
                {...seen(LEAVES, BANKED)}
              ></animate>
              <circle
                r="15"
                fill={PURPLE}
                stroke="#ffffff"
                strokeWidth="2"
              ></circle>
              <path
                d="M-6 0 l4 4 l8 -8"
                fill="none"
                stroke="#fff"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              ></path>
              <animateMotion calcMode="linear" {...trip(LEAVES, BANKED)}>
                <mpath href="#p5"></mpath>
              </animateMotion>
            </g>
          </g>
          <JourneyMascot
            id="jhd"
            x={600}
            y={200}
            size={172}
            sees={{ coins: '-13 1', bank: '14 0' }}
          />
          <g id="bank">
            <rect
              x="790"
              y="135"
              width="190"
              height="130"
              rx="22"
              fill="#ffffff"
            ></rect>
            <text x="815" y="172" className="jt" fontSize="15" fill="#5b5852">
              Your bank
            </text>
            <rect
              x="815"
              y="190"
              width="140"
              height="14"
              rx="7"
              fill="#E8E5DF"
            ></rect>
            <rect
              x="815"
              y="216"
              width="96"
              height="14"
              rx="7"
              fill="#E8E5DF"
            ></rect>
            <circle cx="948" cy="168" r="10" fill={PURPLE}>
              <animate attributeName="r" {...pulse(10, 15)}></animate>
            </circle>
          </g>
        </svg>
        <svg
          className="jmob"
          id="jsvgm"
          viewBox="0 0 360 590"
          role="img"
          aria-label="Illustration: lines from Onchain, London, New York, Berlin and Lagos lead into the TipMe heart, then on to Your bank."
        >
          <defs>
            {MOB.map((src, i) => (
              <path
                key={src.label}
                id={`m${i}`}
                d={`M${src.x} 58 C ${src.x} 160, 180 170, 180 300`}
              ></path>
            ))}
            <path id="m5" d="M180 300 L 180 440"></path>
          </defs>
          <g
            fill="none"
            stroke="rgba(255,255,255,.22)"
            strokeWidth="2"
            strokeDasharray="4 7"
          >
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <use key={i} href={`#m${i}`}></use>
            ))}
          </g>
          <g className="jt" fontSize="12">
            {MOB.map((src) => (
              <g key={src.label}>
                <rect
                  x={src.x - 33}
                  y="20"
                  width="66"
                  height="38"
                  rx="19"
                  fill={src.purple ? PURPLE : '#ffffff'}
                ></rect>
                <text
                  x={src.x}
                  y="43.5"
                  textAnchor="middle"
                  fill={src.purple ? '#ffffff' : INK}
                >
                  {src.label}
                </text>
              </g>
            ))}
          </g>
          <g className="jt" fontSize="15" fontWeight="800" textAnchor="middle">
            {MOB.map((src, i) => (
              <Traveller
                key={src.label}
                sym={src.sym}
                purple={src.purple}
                r={15}
                ty={5}
                path={`#m${i}`}
                start={COIN_STARTS[i] ?? 0}
              />
            ))}
            <g opacity="0">
              <animate
                attributeName="opacity"
                {...seen(LEAVES, BANKED)}
              ></animate>
              <circle
                r="13"
                fill={PURPLE}
                stroke="#ffffff"
                strokeWidth="2"
              ></circle>
              <path
                d="M-5 0 l3.5 3.5 l7 -7"
                fill="none"
                stroke="#fff"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              ></path>
              <animateMotion calcMode="linear" {...trip(LEAVES, BANKED)}>
                <mpath href="#m5"></mpath>
              </animateMotion>
            </g>
          </g>
          <JourneyMascot
            id="jhm"
            x={180}
            y={292}
            size={146}
            sees={{ coins: '0 -12', bank: '0 12' }}
          />
          <rect
            x="85"
            y="440"
            width="190"
            height="120"
            rx="22"
            fill="#ffffff"
          ></rect>
          <text x="108" y="474" className="jt" fontSize="15" fill="#5b5852">
            Your bank
          </text>
          <rect
            x="108"
            y="492"
            width="130"
            height="13"
            rx="6.5"
            fill="#E8E5DF"
          ></rect>
          <rect
            x="108"
            y="516"
            width="88"
            height="13"
            rx="6.5"
            fill="#E8E5DF"
          ></rect>
          <circle cx="252" cy="469" r="9" fill={PURPLE}>
            <animate attributeName="r" {...pulse(9, 14)}></animate>
          </circle>
        </svg>
        <ul className="proof" aria-label="Money you can count on">
          <li>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={CHECK} />
            </svg>
            Checked before it’s celebrated
          </li>
          <li>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="8" />
              <path d="M12 8v4.5l3 2" />
            </svg>
            {WITHDRAWAL_LINE}
          </li>
          <li>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="3" />
              <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
            </svg>
            Identity checks protect payouts
          </li>
          <li>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="9" cy="8" r="3.2" />
              <circle cx="16.5" cy="9.5" r="2.6" />
              <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M14.5 14.6c2.6-.4 4.9 1 5.5 4.4" />
            </svg>
            Real people handle disputes
          </li>
        </ul>
        {/* A div, as in the prototype: a <p> here would take .journey p's 18px and 500. */}
        <div className="small journeynote">
          Illustration. Your first withdrawal can take up to 30 minutes.
        </div>
      </section>
    </div>
  );
}
