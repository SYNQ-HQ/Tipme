import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { DASHBOARD_HREF } from '@/lib/landing/member';
import { MobileMenu } from './mobile-menu';
import { Pill } from './pill';
import { ThemeToggle } from './theme-toggle';

/**
 * The home page's own nav (the shared site header is hidden on this page only). Signed in (owner,
 * 15 Dec 2026), Sign in and Claim give way to one "Open dashboard" pill, as the site header does:
 * CSS picks the twin before first paint (lib/landing/member.ts). The dashboard links don't prefetch:
 * its styles would be preloaded on Home and go unused.
 */
export function Nav() {
  return (
    <header>
      <div className="wrap">
        <nav className="nav" aria-label="Main">
          <a className="logo" href="#top" aria-label="TipMe">
            <Wordmark label={null} />
          </a>
          <div className="links">
            <a className="hide-s" href="#how">
              How it works
            </a>
            <a className="hide-s" href="#pricing">
              Pricing
            </a>
            <a className="hide-s" href="#faq">
              FAQ
            </a>
            <a className="hide-s" href="#business">
              Business
            </a>
            <Link className="hide-s for-guest" href="/sign-in">
              Sign in
            </Link>
            <ThemeToggle />
            <Pill href="#claim" variant="purple" className="pill-sm for-guest">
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
            <MobileMenu />
          </div>
        </nav>
      </div>
    </header>
  );
}
