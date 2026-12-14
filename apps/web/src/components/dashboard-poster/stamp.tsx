import type { ReactNode } from 'react';

/**
 * A fact stated flat: label small above, value big, change small below. Stamps alternate black
 * and white in their row. `change.tone` is 'up', 'down' or '' (no colour).
 */
export function Stamp({
  label,
  value,
  change,
  onClick,
}: {
  label: string;
  value: ReactNode;
  change?: { text: ReactNode; tone: string };
  /** A stamp that opens something (the poster Business's places): a button, same look. */
  onClick?: () => void;
}) {
  const inside = (
    <>
      <span>{label}</span>
      <b className="dp-num">{value}</b>
      {change ? (
        <small className={change.tone ? `dp-${change.tone}` : undefined}>
          {change.text}
        </small>
      ) : null}
    </>
  );
  return onClick ? (
    <button type="button" className="dp-stamp" onClick={onClick}>
      {inside}
    </button>
  ) : (
    <div className="dp-stamp">{inside}</div>
  );
}
