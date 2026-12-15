import Link from 'next/link';
import type { ReactNode } from 'react';

export type PillVariant = 'purple' | 'ink' | 'black' | 'white';

/**
 * The prototype's pill button (colours from the variant: purple, the page's ink, black, white).
 * A link when it has an href, otherwise a button. The press ripple and pop come from the driver.
 */
export function Pill({
  href,
  variant = 'ink',
  className,
  prefetch,
  children,
  ...rest
}: {
  href?: string;
  /** Passed to the link: false where the target's payload would be preloaded and unused. */
  prefetch?: boolean;
  variant?: PillVariant;
  className?: string;
  children: ReactNode;
} & Omit<
  React.ComponentPropsWithoutRef<'a'> &
    React.ComponentPropsWithoutRef<'button'>,
  'href' | 'className' | 'children'
>) {
  const cls = ['pill', `pill-${variant}`, className].filter(Boolean).join(' ');
  if (href !== undefined)
    return (
      <Link
        href={href}
        className={cls}
        {...(prefetch === false ? { prefetch: false } : {})}
      >
        {children}
      </Link>
    );
  return (
    <button type="button" className={cls} {...rest}>
      {children}
    </button>
  );
}
