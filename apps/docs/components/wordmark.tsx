/**
 * The TipMe logo, drawn as apps/web draws it (components/brand.tsx, globals.css `.wordmark`): two
 * masks cut from the owner's file, so the ink part can turn white on dark grounds while the accent
 * stays TipMe purple. The PNGs are byte-identical copies of apps/web/public/brand (test/assets).
 */
export function Wordmark({
  className,
  label = 'TipMe',
}: {
  className?: string;
  label?: string | null;
}) {
  return (
    <span
      className={className ? `wordmark ${className}` : 'wordmark'}
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true })}
    />
  );
}
