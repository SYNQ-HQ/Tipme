/** The reference's line icons (reference/every-screen.html, `P`), for the lower half of Home. */
const PATHS = {
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  share: 'M12 15V3M7.5 7.5L12 3l4.5 4.5M5 12v8h14v-8',
  chev: 'M9 6l6 6-6 6',
  lock: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  withdraw:
    'M12 15V4M7.5 8.5L12 4l4.5 4.5M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5',
} as const;

export type LowerIconName = keyof typeof PATHS;

/** A 20px stroke icon, hidden from assistive technology (the control names itself). */
export function LowerIcon({ name }: { name: LowerIconName }) {
  return (
    <svg
      className="dp-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The reference's heart (`HEART`), for the empty tips list. */
export const HEART_PATH =
  'M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z';
