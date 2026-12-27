import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { MobileMenu } from '@/components/landing/mobile-menu';
import { Pill } from '@/components/landing/pill';
import { ThemeToggle } from '@/components/landing/theme-toggle';
import { DASHBOARD_HREF } from '@/lib/landing/member';

/** Home's own links (components/landing/nav.tsx), from another page. */
const LINKS = [
  ['/#how', 'How it works'],
  ['/#pricing', 'Pricing'],
  ['/#faq', 'FAQ'],
  ['/#business', 'Business'],
] as const;
const CLAIM = '/sign-up';

/** Home's nav on the website's other pages: the same bar and phone menu, leading back to Home. */
export function SiteNav() {
  return (
    <header>
      <div className="wrap">
        <nav className="nav" aria-label="Main">
          <Link className="logo" href="/" aria-label="TipMe home">
            <Wordmark label={null} />
          </Link>
          <div className="links">
            {LINKS.map(([href, label]) => (
              <Link key={href} className="hide-s" href={href}>
                {label}
              </Link>
            ))}
            <Link className="hide-s for-guest" href="/sign-in">
              Sign in
            </Link>
            <ThemeToggle />
            <Pill href={CLAIM} variant="purple" className="pill-sm for-guest">
              Claim your handle →
            </Pill>
            <Pill
              href={DASHBOARD_HREF}
              variant="purple"
              className="pill-sm for-member"
              prefetch={false}
            >
              Open dashboard →
            </Pill>
            <MobileMenu links={LINKS} claimHref={CLAIM} />
          </div>
        </nav>
      </div>
    </header>
  );
}
