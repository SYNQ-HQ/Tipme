import type { CSSProperties } from 'react';
import { WITHDRAWAL_LINE } from '@/lib/landing/copy';
import { Sticker } from './sticker';

const CHECK = 'M5 12.5l4.5 4.5L19 7.5';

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
          aria-label="Illustration: tips in pounds from London, dollars from New York, euros from Berlin and naira from Lagos flow into one TipMe balance, then to your bank."
        >
          <defs>
            <path id="p1" d="M190 62 C 360 62, 420 200, 560 200"></path>
            <path id="p2" d="M190 152 C 360 152, 420 200, 560 200"></path>
            <path id="p3" d="M190 248 C 360 248, 420 200, 560 200"></path>
            <path id="p4" d="M190 338 C 360 338, 420 200, 560 200"></path>
            <path id="p5" d="M660 200 L 790 200"></path>
          </defs>
          <g
            fill="none"
            stroke="rgba(255,255,255,.22)"
            strokeWidth="2"
            strokeDasharray="4 8"
          >
            <use href="#p1"></use>
            <use href="#p2"></use>
            <use href="#p3"></use>
            <use href="#p4"></use>
            <use href="#p5"></use>
          </g>
          <g className="jt" fontSize="17">
            <rect
              x="20"
              y="40"
              width="170"
              height="44"
              rx="22"
              fill="#ffffff"
            ></rect>
            <text x="105" y="68" textAnchor="middle" fill="#0b0b0b">
              London · £
            </text>
            <rect
              x="20"
              y="130"
              width="170"
              height="44"
              rx="22"
              fill="#ffffff"
            ></rect>
            <text x="105" y="158" textAnchor="middle" fill="#0b0b0b">
              New York · $
            </text>
            <rect
              x="20"
              y="226"
              width="170"
              height="44"
              rx="22"
              fill="#ffffff"
            ></rect>
            <text x="105" y="254" textAnchor="middle" fill="#0b0b0b">
              Berlin · €
            </text>
            <rect
              x="20"
              y="316"
              width="170"
              height="44"
              rx="22"
              fill="#7A32F9"
            ></rect>
            <text
              className="money"
              x="105"
              y="344"
              textAnchor="middle"
              fill="#ffffff"
            >
              Lagos · ₦
            </text>
          </g>
          <g className="jt" fontSize="18" fontWeight="800" textAnchor="middle">
            <g>
              <circle r="19" fill="#ffffff"></circle>
              <text y="6" fill="#0b0b0b">
                £
              </text>
              <animateMotion
                dur="3.2s"
                repeatCount="indefinite"
                begin="0s"
                keyPoints="0;1;1"
                keyTimes="0;.62;1"
                calcMode="linear"
              >
                <mpath href="#p1"></mpath>
              </animateMotion>
            </g>
            <g>
              <circle r="19" fill="#ffffff"></circle>
              <text y="6" fill="#0b0b0b">
                $
              </text>
              <animateMotion
                dur="3.2s"
                repeatCount="indefinite"
                begin=".8s"
                keyPoints="0;1;1"
                keyTimes="0;.62;1"
                calcMode="linear"
              >
                <mpath href="#p2"></mpath>
              </animateMotion>
            </g>
            <g>
              <circle r="19" fill="#ffffff"></circle>
              <text y="6" fill="#0b0b0b">
                €
              </text>
              <animateMotion
                dur="3.2s"
                repeatCount="indefinite"
                begin="1.6s"
                keyPoints="0;1;1"
                keyTimes="0;.62;1"
                calcMode="linear"
              >
                <mpath href="#p3"></mpath>
              </animateMotion>
            </g>
            <g>
              <circle
                r="19"
                fill="#7A32F9"
                stroke="#ffffff"
                strokeWidth="2"
              ></circle>
              <text className="money" y="6" fill="#ffffff">
                ₦
              </text>
              <animateMotion
                dur="3.2s"
                repeatCount="indefinite"
                begin="2.4s"
                keyPoints="0;1;1"
                keyTimes="0;.62;1"
                calcMode="linear"
              >
                <mpath href="#p4"></mpath>
              </animateMotion>
            </g>
            <g>
              <circle
                r="15"
                fill="#7A32F9"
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
            <rect
              x="540"
              y="140"
              width="120"
              height="120"
              rx="30"
              fill="#7A32F9"
            ></rect>
            <text
              x="600"
              y="208"
              textAnchor="middle"
              className="jt"
              fontSize="26"
              fill="#ffffff"
              fontWeight="800"
            >
              tipme
            </text>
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
            <circle cx="948" cy="168" r="10" fill="#7A32F9">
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
          aria-label="Illustration: tips in pounds, dollars, euros and naira flow into one TipMe balance, then to your bank."
        >
          <defs>
            <path id="m1" d="M45 58 C 45 160, 180 150, 180 250"></path>
            <path id="m2" d="M133 58 C 133 160, 180 150, 180 250"></path>
            <path id="m3" d="M221 58 C 221 160, 180 150, 180 250"></path>
            <path id="m4" d="M309 58 C 309 160, 180 150, 180 250"></path>
            <path id="m5" d="M180 350 L 180 440"></path>
          </defs>
          <g
            fill="none"
            stroke="rgba(255,255,255,.22)"
            strokeWidth="2"
            strokeDasharray="4 7"
          >
            <use href="#m1"></use>
            <use href="#m2"></use>
            <use href="#m3"></use>
            <use href="#m4"></use>
            <use href="#m5"></use>
          </g>
          <g className="jt" fontSize="13">
            <rect
              x="4"
              y="20"
              width="82"
              height="38"
              rx="19"
              fill="#ffffff"
            ></rect>
            <text x="45" y="44" textAnchor="middle" fill="#0b0b0b">
              London
            </text>
            <rect
              x="92"
              y="20"
              width="82"
              height="38"
              rx="19"
              fill="#ffffff"
            ></rect>
            <text x="133" y="44" textAnchor="middle" fill="#0b0b0b">
              New York
            </text>
            <rect
              x="180"
              y="20"
              width="82"
              height="38"
              rx="19"
              fill="#ffffff"
            ></rect>
            <text x="221" y="44" textAnchor="middle" fill="#0b0b0b">
              Berlin
            </text>
            <rect
              x="268"
              y="20"
              width="82"
              height="38"
              rx="19"
              fill="#7A32F9"
            ></rect>
            <text x="309" y="44" textAnchor="middle" fill="#ffffff">
              Lagos
            </text>
          </g>
          <g className="jt" fontSize="15" fontWeight="800" textAnchor="middle">
            <g>
              <circle r="15" fill="#ffffff"></circle>
              <text y="5" fill="#0b0b0b">
                £
              </text>
              <animateMotion
                dur="3.2s"
                repeatCount="indefinite"
                begin="0.0s"
                keyPoints="0;1;1"
                keyTimes="0;.62;1"
                calcMode="linear"
              >
                <mpath href="#m1"></mpath>
              </animateMotion>
            </g>
            <g>
              <circle r="15" fill="#ffffff"></circle>
              <text y="5" fill="#0b0b0b">
                $
              </text>
              <animateMotion
                dur="3.2s"
                repeatCount="indefinite"
                begin="0.8s"
                keyPoints="0;1;1"
                keyTimes="0;.62;1"
                calcMode="linear"
              >
                <mpath href="#m2"></mpath>
              </animateMotion>
            </g>
            <g>
              <circle r="15" fill="#ffffff"></circle>
              <text y="5" fill="#0b0b0b">
                €
              </text>
              <animateMotion
                dur="3.2s"
                repeatCount="indefinite"
                begin="1.6s"
                keyPoints="0;1;1"
                keyTimes="0;.62;1"
                calcMode="linear"
              >
                <mpath href="#m3"></mpath>
              </animateMotion>
            </g>
            <g>
              <circle
                r="15"
                fill="#7A32F9"
                stroke="#ffffff"
                strokeWidth="2"
              ></circle>
              <text className="money" y="5" fill="#ffffff">
                ₦
              </text>
              <animateMotion
                dur="3.2s"
                repeatCount="indefinite"
                begin="2.4s"
                keyPoints="0;1;1"
                keyTimes="0;.62;1"
                calcMode="linear"
              >
                <mpath href="#m4"></mpath>
              </animateMotion>
            </g>
            <g>
              <circle
                r="13"
                fill="#7A32F9"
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
          <rect
            x="130"
            y="250"
            width="100"
            height="100"
            rx="26"
            fill="#7A32F9"
          ></rect>
          <text
            x="180"
            y="307"
            textAnchor="middle"
            className="jt"
            fontSize="22"
            fontWeight="800"
            fill="#ffffff"
          >
            tipme
          </text>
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
          <circle cx="252" cy="469" r="9" fill="#7A32F9">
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
            To your bank in about 30 minutes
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
        <p className="small journeynote">
          {WITHDRAWAL_LINE}. Illustration. Some payouts wait for an identity
          check first.
        </p>
      </section>
    </div>
  );
}
