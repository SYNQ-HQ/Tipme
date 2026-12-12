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
  children,
  ...rest
}: {
  href?: string;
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
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  return (
    <button type="button" className={cls} {...rest}>
      {children}
    </button>
  );
}
