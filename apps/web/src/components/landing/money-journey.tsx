import type { CSSProperties } from 'react';
import { WITHDRAWAL_LINE } from '@/lib/landing/copy';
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
// One coin every 0.64s, so the five share the 3.2s loop evenly. The later ones start part-way
// through their loop (a negative begin) rather than waiting: a coin waiting to begin would sit at
// the picture's top-left corner.
const BEGINS = ['0s', '-2.56s', '-1.92s', '-1.28s', '-0.64s'];

/** A coin that rides a source's dotted path into the heart (and waits there, hidden by it). */
function Traveller({
  sym,
  purple,
  r,
  ty,
  path,
  begin,
}: {
  sym: string;
  purple: boolean;
  r: number;
  ty: number;
  path: string;
  begin: string | undefined;
}) {
  return (
    <g>
      <circle
        r={r}
        fill={purple ? PURPLE : '#ffffff'}
        {...(purple ? { stroke: '#ffffff', strokeWidth: 2 } : {})}
      ></circle>
      <text y={ty} fill={purple ? '#ffffff' : INK}>
        {sym}
      </text>
      <animateMotion
        dur="3.2s"
        repeatCount="indefinite"
        begin={begin}
        keyPoints="0;1;1"
        keyTimes="0;.62;1"
        calcMode="linear"
      >
        <mpath href={path}></mpath>
      </animateMotion>
    </g>
  );
}

// The hero's 3D heart's outline (its THREE.Shape, y flipped), 3.1 wide and 2.8 tall, centred
// 0.15 above the origin.
const HEART =
  'M0 1.25 C-0.5 0.8 -1.55 0.15 -1.55 -0.6 C-1.55 -1.2 -1.1 -1.55 -0.65 -1.55 C-0.3 -1.55 -0.08 -1.35 0 -1.1 C0.08 -1.35 0.3 -1.55 0.65 -1.55 C1.1 -1.55 1.55 -1.2 1.55 -0.6 C1.55 0.15 0.5 0.8 0 1.25 Z';

/**
 * The hub: the hero's glassy purple heart, flat. Lilac glass lit from the top left, a pink and
 * blue rim light like the 3D heart's iridescence, a soft glow inside its point and a white shine
 * on each lobe, over a purple halo. `id` keeps each picture's gradients its own (the hidden
 * picture's defs would not paint the shown one).
 */
function JourneyHeart({
  id,
  x,
  y,
  scale,
}: {
  id: string;
  x: number;
  y: number;
  scale: number;
}) {
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <g className="jheart" aria-label="TipMe">
      <title>TipMe</title>
      <defs>
        <radialGradient id={`${id}-halo`}>
          <stop offset="0" stopColor="#9a63ff" stopOpacity=".55"></stop>
          <stop offset="1" stopColor="#7A32F9" stopOpacity="0"></stop>
        </radialGradient>
        <radialGradient
          id={`${id}-glass`}
          cx=".36"
          cy=".3"
          r=".85"
          fx=".3"
          fy=".22"
        >
          <stop offset="0" stopColor="#efe4ff"></stop>
          <stop offset=".28" stopColor="#c7a6ff"></stop>
          <stop offset=".62" stopColor="#9358fb"></stop>
          <stop offset="1" stopColor="#5a22cc"></stop>
        </radialGradient>
        <radialGradient id={`${id}-core`} cx=".5" cy=".78" r=".5">
          <stop offset="0" stopColor="#ffd9f4" stopOpacity=".55"></stop>
          <stop offset="1" stopColor="#ffd9f4" stopOpacity="0"></stop>
        </radialGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9fe3ff"></stop>
          <stop offset=".45" stopColor="#ffffff" stopOpacity=".5"></stop>
          <stop offset="1" stopColor="#ff7fdc"></stop>
        </linearGradient>
        <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".95"></stop>
          <stop offset="1" stopColor="#ffffff" stopOpacity="0"></stop>
        </linearGradient>
      </defs>
      <ellipse
        cx={x}
        cy={y + 4}
        rx={scale * 2.3}
        ry={scale * 2.1}
        fill={u('halo')}
      ></ellipse>
      <g transform={`translate(${x} ${y + scale * 0.15}) scale(${scale})`}>
        <path d={HEART} fill={u('glass')}></path>
        <path d={HEART} fill={u('core')}></path>
        <path
          d={HEART}
          fill="none"
          stroke={u('rim')}
          strokeWidth=".09"
          strokeLinejoin="round"
        ></path>
        <path
          d="M-1.22 -0.62 C-1.24 -1.05 -0.95 -1.3 -0.62 -1.3"
          fill="none"
          stroke={u('shine')}
          strokeWidth=".16"
          strokeLinecap="round"
        ></path>
        <ellipse
          cx=".72"
          cy="-1.12"
          rx=".2"
          ry=".09"
          transform="rotate(-18 .72 -1.12)"
          fill="#ffffff"
          fillOpacity=".8"
        ></ellipse>
      </g>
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
          aria-label="Illustration: tips onchain and in pounds from London, dollars from New York, euros from Berlin and naira from Lagos flow into one TipMe balance, then to your bank."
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
                begin={BEGINS[i]}
              />
            ))}
            <g>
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
              <animateMotion dur="1.6s" repeatCount="indefinite" begin="0s">
                <mpath href="#p5"></mpath>
              </animateMotion>
            </g>
          </g>
          <g id="hub">
            <JourneyHeart id="jhd" x={600} y={200} scale={42} />
          </g>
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
              <animate
                attributeName="r"
                values="10;14;10"
                dur="3.2s"
                repeatCount="indefinite"
              ></animate>
            </circle>
          </g>
        </svg>
        <svg
          className="jmob"
          id="jsvgm"
          viewBox="0 0 360 590"
          role="img"
          aria-label="Illustration: tips onchain and in pounds, dollars, euros and naira flow into one TipMe balance, then to your bank."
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
                begin={BEGINS[i]}
              />
            ))}
            <g>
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
              <animateMotion dur="1.6s" repeatCount="indefinite">
                <mpath href="#m5"></mpath>
              </animateMotion>
            </g>
          </g>
          <JourneyHeart id="jhm" x={180} y={300} scale={34} />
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
            <animate
              attributeName="r"
              values="9;13;9"
              dur="3.2s"
              repeatCount="indefinite"
            ></animate>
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
