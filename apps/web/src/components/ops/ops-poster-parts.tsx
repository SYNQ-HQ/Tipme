'use client';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useHold } from '@/app/dashboard/use-hold';
import { Chip } from '@/components/dashboard-poster';
import { shake, sparks } from '@/components/dashboard-poster/effects';
import { useCountUp } from '@/components/dashboard-poster/lower/use-count-up';
import { PosterSticker } from '@/components/dashboard-poster/poster-sticker';
import { playSound } from '@/components/dashboard-poster/sound-toggle';
import type { StickerKind } from '@/components/landing/sticker';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { slamMotion, type PosterSay } from '@/lib/ops-poster';

// The admin poster's shared parts (plans 2026-12-14-ops-poster-shell and -now; reference/admin.html
// lhd, ocard, otbl and oslam): every admin poster screen is built from these.

/** The sentence under the giant thing, with its one highlighted part. */
export function Say({ text, highlight }: PosterSay) {
  const at = highlight ? text.indexOf(highlight) : -1;
  if (at === -1) return <p className="dp-say dp-rl">{text}</p>;
  return (
    <p className="dp-say dp-rl">
      {text.slice(0, at)}
      <em>{highlight}</em>
      {text.slice(at + highlight.length)}
    </p>
  );
}

/**
 * The poster head (reference lhd): a sticker in the corner, the chip, the voice line, the giant
 * answer, the sentence and whatever acts on it. The page's heading is its name, read by screen
 * readers only (as the Overview's), since the voice line is half a sentence.
 */
export function PosterHead({
  title,
  chip,
  hi,
  big,
  say,
  sticker,
  children,
}: {
  title: string;
  chip: string;
  hi: string;
  big: ReactNode;
  say: PosterSay | null;
  sticker: { kind: StickerKind; tilt: number; symbol?: string };
  children?: ReactNode;
}) {
  return (
    <section className="ops-lhd" aria-label={title}>
      <h1 className="dp-sr">{title}</h1>
      <PosterSticker
        kind={sticker.kind}
        symbol={sticker.symbol}
        style={
          {
            top: '6%',
            right: '8%',
            '--sr': `${sticker.tilt}deg`,
          } as CSSProperties
        }
      />
      <div className="dp-rl">
        <Chip>{chip}</Chip>
      </div>
      <p className="dp-hi dp-rl">{hi}</p>
      {big}
      {say && <Say text={say.text} highlight={say.highlight} />}
      {children}
    </section>
  );
}

/**
 * The giant number (reference lbig with data-count): counts up from 0, at once under reduced
 * motion. A count that isn't a plain number ("51+") or isn't read yet ("—") shows as it is.
 */
export function GiantCount({ value, label }: { value: string; label: string }) {
  const plain = /^\d+$/.test(value) ? Number(value) : null;
  const shown = useCountUp(plain);
  return (
    <div className="ops-big dp-num dp-rl">
      <span aria-hidden="true">{plain === null ? value : (shown ?? 0)}</span>
      <span className="dp-sr">
        {label} {value}
      </span>
    </div>
  );
}

/** The calm card (reference ocard). */
export function OpsCard({
  title,
  right,
  children,
}: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="ops-card dp-rv" aria-label={title}>
      <div className="ops-cardhead">
        <h3>{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

export type OpsTableRow = {
  key: string;
  cells: ReactNode[];
  /** The row opens its sheet: the whole row is a target, its first cell the button. */
  onOpen?: () => void;
  /** The button's name when the first cell's text doesn't say enough. */
  openLabel?: string;
};

/**
 * Dense data (reference .ot): 14px, the only calm part of the page. A row that opens a sheet is
 * clicked anywhere; for the keyboard and screen readers its first cell is a button.
 */
export function OpsTable({
  label,
  head,
  rows,
}: {
  label: string;
  head: string[];
  rows: OpsTableRow[];
}) {
  return (
    <div className="ops-ot">
      <table aria-label={label}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.key}
              className={row.onOpen ? 'ops-open' : undefined}
              onClick={row.onOpen}
            >
              {row.cells.map((cell, i) => (
                <td key={i}>
                  {i === 0 && row.onOpen ? (
                    <button
                      type="button"
                      className="ops-rowbtn"
                      aria-label={row.openLabel}
                      aria-haspopup="dialog"
                    >
                      {cell}
                    </button>
                  ) : (
                    cell
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The slammed stamp (MOTION; reference oslam): the word lands, the poster shakes, sparks fly and
 * the thud plays (sound on only). Reduced motion and lite mode: the stamp shows still, nothing
 * shakes or flies.
 */
export function useSlam(root: React.RefObject<HTMLDivElement | null>) {
  const [slam, setSlam] = useState<{ text: string; n: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const fire = (text: string) => {
    setSlam((was) => ({ text, n: (was?.n ?? 0) + 1 }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSlam(null), 1200);
    playSound('thud');
    const motion = slamMotion({
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      lite: readDashboardLite(window),
    });
    if (motion.shake && root.current) shake(root.current);
    if (motion.sparks) sparks(window.innerWidth / 2, window.innerHeight * 0.42);
  };
  const stamp = slam && (
    <div key={slam.n} className="ops-slam" aria-hidden="true">
      {slam.text}
    </div>
  );
  return { fire, stamp };
}

/**
 * Hold the pill for 0.9 s to do a serious thing (reference ohold, .pill.hold): it fills while held
 * and letting go early does nothing. Enter or Space opens the same next step at once.
 */
export function HoldPill({
  label,
  name,
  onDone,
}: {
  label: string;
  /** What holding does, in full ("Hold to approve: Change a page’s fee"). */
  name: string;
  onDone: () => void;
}) {
  const { attach, holding, handlers } = useHold(onDone, true);
  return (
    <button
      type="button"
      ref={attach}
      className={`dp-pill dp-pill-purple ops-holdpill${holding ? ' ops-on' : ''}`}
      aria-label={name}
      {...handlers}
    >
      {label}
    </button>
  );
}
