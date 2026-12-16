import { HINT_MOVES, type HintMoveIcon } from '@/lib/dashboard-hints';

// The board's icon for each move (hints2.js MI), drawn as the poster's line icons.
const PATHS: Record<HintMoveIcon, string> = {
  hold: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  eye: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.7 8.5 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  coin: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  note: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',
  rope: 'M3 6c4 3 14 3 18 0M7 8v4h4V8M15 8v5h4V8',
  type: 'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14h8',
  circle:
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  bar: 'M3 9h18v6H3zM3 9h9v6H3z',
  sticker:
    'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  sound: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6',
  set: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4',
  wipe: 'M12 21a9 9 0 0 1 0-18M12 3a9 9 0 0 1 9 9',
};

/**
 * S2 (hints board, owner 15 Dec 2026): "Hold, drag, throw.", every hidden move in the dashboard in
 * one list, under the quick answers, so nothing is lost once the hints have gone. Always shown,
 * whatever "Show tips again" says. One column, two from 900px.
 */
export function HintMoves({ id }: { id: string }) {
  return (
    <section
      className="dph-card dph-moves-card dp-rv"
      aria-labelledby={`${id}-moves`}
    >
      <h2 id={`${id}-moves`} className="dph-h2">
        Hold, drag, throw.
      </h2>
      <p className="dph-moves-sub">
        Every hidden move in your dashboard, in one place.
      </p>
      <ul className="dph-moves">
        {HINT_MOVES.map((move) => (
          <li key={move.title}>
            <span className="dph-moves-ic" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                focusable="false"
              >
                <path d={PATHS[move.icon]} />
              </svg>
            </span>
            <div>
              <b>{move.title}</b>
              <span>{move.say}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
