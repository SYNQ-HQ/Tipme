/** The hero's still poster (the reference SVG): the first paint and the no-3D / lite fallback. Decorative. */
export function HeroPoster() {
  return (
    <div className="poster" id="poster" aria-hidden="true">
      <svg viewBox="0 0 560 480">
        <defs>
          <linearGradient id="pgH" x1="0" y1="0" x2=".6" y2="1">
            <stop offset="0" stopColor="#e2d3ff" />
            <stop offset=".45" stopColor="#b58cff" />
            <stop offset="1" stopColor="#7A32F9" />
          </linearGradient>
          <radialGradient id="pgC" cx=".35" cy=".3" r=".85">
            <stop offset="0" stopColor="#c9a9ff" />
            <stop offset=".5" stopColor="#7A32F9" />
            <stop offset="1" stopColor="#3d1296" />
          </radialGradient>
          <radialGradient id="pgS" cx=".5" cy=".5" r=".5">
            <stop offset="0" stopColor="#000" stopOpacity=".18" />
            <stop offset="1" stopColor="#000" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="280" cy="440" rx="190" ry="22" fill="url(#pgS)" />
        <path
          transform="translate(150 70) scale(8.1)"
          d="M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z"
          fill="url(#pgH)"
        />
        <ellipse
          cx="225"
          cy="150"
          rx="38"
          ry="20"
          fill="#fff"
          opacity=".45"
          transform="rotate(-30 225 150)"
        />
        <g>
          <circle
            cx="458"
            cy="92"
            r="42"
            fill="url(#pgC)"
            stroke="#fff"
            strokeWidth="3"
          />
          <circle
            cx="458"
            cy="92"
            r="30.2"
            fill="none"
            stroke="#fff"
            strokeOpacity=".4"
            strokeWidth="2"
          />
          <text
            className="money"
            x="458"
            y="107.1"
            textAnchor="middle"
            fontFamily="var(--font-manrope), sans-serif"
            fontWeight="800"
            fontSize="42"
            fill="#fff"
          >
            ₦
          </text>
          <ellipse
            cx="443.3"
            cy="71.0"
            rx="10.5"
            ry="5.0"
            fill="#fff"
            opacity=".5"
            transform="rotate(-30 443.3 71.0)"
          />
        </g>
        <g>
          <circle
            cx="88"
            cy="150"
            r="30"
            fill="url(#pgC)"
            stroke="#fff"
            strokeWidth="3"
          />
          <circle
            cx="88"
            cy="150"
            r="21.6"
            fill="none"
            stroke="#fff"
            strokeOpacity=".4"
            strokeWidth="2"
          />
          <text
            x="88"
            y="160.8"
            textAnchor="middle"
            fontFamily="var(--font-manrope), sans-serif"
            fontWeight="800"
            fontSize="30"
            fill="#fff"
          >
            £
          </text>
          <ellipse
            cx="77.5"
            cy="135.0"
            rx="7.5"
            ry="3.6"
            fill="#fff"
            opacity=".5"
            transform="rotate(-30 77.5 135.0)"
          />
        </g>
        <g>
          <circle
            cx="110"
            cy="58"
            r="22"
            fill="url(#pgC)"
            stroke="#fff"
            strokeWidth="3"
          />
          <circle
            cx="110"
            cy="58"
            r="15.8"
            fill="none"
            stroke="#fff"
            strokeOpacity=".4"
            strokeWidth="2"
          />
          <text
            x="110"
            y="65.9"
            textAnchor="middle"
            fontFamily="var(--font-manrope), sans-serif"
            fontWeight="800"
            fontSize="22"
            fill="#fff"
          >
            $
          </text>
          <ellipse
            cx="102.3"
            cy="47.0"
            rx="5.5"
            ry="2.6"
            fill="#fff"
            opacity=".5"
            transform="rotate(-30 102.3 47.0)"
          />
        </g>
        <g>
          <circle
            cx="470"
            cy="250"
            r="24"
            fill="url(#pgC)"
            stroke="#fff"
            strokeWidth="3"
          />
          <circle
            cx="470"
            cy="250"
            r="17.3"
            fill="none"
            stroke="#fff"
            strokeOpacity=".4"
            strokeWidth="2"
          />
          <text
            x="470"
            y="258.6"
            textAnchor="middle"
            fontFamily="var(--font-manrope), sans-serif"
            fontWeight="800"
            fontSize="24"
            fill="#fff"
          >
            €
          </text>
          <ellipse
            cx="461.6"
            cy="238.0"
            rx="6.0"
            ry="2.9"
            fill="#fff"
            opacity=".5"
            transform="rotate(-30 461.6 238.0)"
          />
        </g>
        <g transform="translate(390 330)">
          <path d="M-62 40a62 62 0 0 1 124 0z" fill="url(#pgC)" />
          <rect x="-72" y="38" width="144" height="16" rx="8" fill="#0b0b0b" />
          <circle cy="-30" r="9" fill="#e8e5df" />
          <ellipse
            cx="-24"
            cy="2"
            rx="16"
            ry="8"
            fill="#fff"
            opacity=".45"
            transform="rotate(-35 -24 2)"
          />
        </g>
      </svg>
    </div>
  );
}
