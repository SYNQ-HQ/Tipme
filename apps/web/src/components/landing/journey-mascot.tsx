import { keyed, LANDINGS, LOOP, SQUEEZE, timed } from '@/lib/landing/journey';

const ART = '/illustrations/tip-heart-';

/** A smile on the art's 640 grid: half its width, and how deep it goes. */
const smile = (half: number, deep: number) =>
  `M${320 - half} 338Q320 ${338 + deep} ${320 + half} 338`;
const CALM = smile(44, 24);
const GLAD = smile(76, 58);

// A small gulp as each coin lands, and a light press as it squeezes the payment out.
const GULPS = keyed([
  [0, '1 1'],
  ...LANDINGS.flatMap((at): [number, string][] => [
    [at - 0.08, '1 1'],
    [at + 0.06, '1.07 .93'],
    [at + 0.2, '.98 1.03'],
    [at + 0.34, '1 1'],
  ]),
  [SQUEEZE.shut, '1 1'],
  [SQUEEZE.shut + 0.2, '1.03 .98'],
  [SQUEEZE.shut + 0.38, '.98 1.03'],
  [SQUEEZE.open + 0.05, '1 1'],
  [LOOP, '1 1'],
]);

// The smile grows with every coin, and rests once the money is in the bank.
const SMILES = keyed([
  [0, CALM],
  [1.8, CALM],
  ...LANDINGS.flatMap((at, i): [number, string][] => [
    [at + 0.08, smile(56 + i * 6, 42 + i * 6)],
    [at + 0.3, smile(52 + i * 6, 34 + i * 6)],
  ]),
  [5.6, GLAD],
  [6.1, CALM],
  [LOOP, CALM],
]);

const SHUT = timed(0, SQUEEZE.shut, SQUEEZE.open, LOOP);

/**
 * The hub of the money journey: TipMe's mascot (the dashboard's heart, components/dashboard-redesign/
 * heart.tsx, smaller art). It watches the coins come in, gulps and smiles as each lands, squeezes
 * the payment out and looks after it. `sees` is where its eyes go: to the coins, then to the bank.
 */
export function JourneyMascot({
  id,
  x,
  y,
  size,
  sees,
}: {
  id: string;
  x: number;
  y: number;
  size: number;
  sees: { coins: string; bank: string };
}) {
  return (
    <g className="jmascot" role="img" aria-label="TipMe">
      <title>TipMe</title>
      <defs>
        <radialGradient id={`${id}-halo`}>
          <stop offset="0" stopColor="#9a63ff" stopOpacity=".55"></stop>
          <stop offset="1" stopColor="#7A32F9" stopOpacity="0"></stop>
        </radialGradient>
      </defs>
      <ellipse
        cx={x}
        cy={y}
        rx={size * 0.72}
        ry={size * 0.66}
        fill={`url(#${id}-halo)`}
      ></ellipse>
      {/* Its point stays put while the rest of it stretches. */}
      <g transform={`translate(${x} ${y + size * 0.33})`}>
        <g>
          <animateTransform
            attributeName="transform"
            type="scale"
            {...GULPS}
          ></animateTransform>
          <g
            transform={`translate(${-size / 2} ${-size * 0.8}) scale(${size / 640})`}
          >
            <g>
              <animate
                attributeName="opacity"
                calcMode="discrete"
                values="1;0;1;1"
                {...SHUT}
              ></animate>
              <image
                href={`${ART}blank-small.webp`}
                width="640"
                height="640"
              ></image>
              <g>
                <animateTransform
                  attributeName="transform"
                  type="translate"
                  {...keyed([
                    [0, '0 0'],
                    [0.5, sees.coins],
                    [4.1, sees.coins],
                    [SQUEEZE.shut, '0 0'],
                    [SQUEEZE.open, sees.bank],
                    [5.7, sees.bank],
                    [6.1, '0 0'],
                    [LOOP, '0 0'],
                  ])}
                ></animateTransform>
                {[219.5, 361.5].map((left) => (
                  <image
                    key={left}
                    href={`${ART}eye.webp`}
                    x={left}
                    y="237"
                    width="59"
                    height="70"
                  ></image>
                ))}
              </g>
              <g fill="none" strokeLinecap="round">
                <path
                  d={GLAD}
                  transform="translate(0 8)"
                  stroke="#a26bff"
                  strokeWidth="13"
                  opacity=".75"
                >
                  <animate attributeName="d" {...SMILES}></animate>
                </path>
                <path d={GLAD} stroke="#0d0713" strokeWidth="15">
                  <animate attributeName="d" {...SMILES}></animate>
                </path>
              </g>
            </g>
            <g opacity="0">
              <animate
                attributeName="opacity"
                calcMode="discrete"
                values="0;1;0;0"
                {...SHUT}
              ></animate>
              <image
                href={`${ART}squeeze-small.webp`}
                width="640"
                height="640"
              ></image>
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}
