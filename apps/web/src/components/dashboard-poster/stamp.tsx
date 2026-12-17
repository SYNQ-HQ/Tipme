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
  className,
}: {
  label: string;
  value: ReactNode;
  change?: { text: ReactNode; tone: string };
  /** A stamp that opens something (the poster Business's places): a button, same look. */
  onClick?: () => void;
  /** An extra class on the stamp (the poster Giving's white Paid out stamp). */
  className?: string;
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
  const name = className ? `dp-stamp ${className}` : 'dp-stamp';
  return onClick ? (
    <button type="button" className={name} onClick={onClick}>
      {inside}
    </button>
  ) : (
    <div className={name}>{inside}</div>
  );
}
