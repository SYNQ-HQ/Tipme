import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { MobileMenu } from './mobile-menu';
import { Pill } from './pill';
import { ThemeToggle } from './theme-toggle';

/** The home page's own nav (the shared site header is hidden on this page only). */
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
            <Link className="hide-s" href="/sign-in">
              Sign in
            </Link>
            <ThemeToggle />
            <Pill href="#claim" variant="purple" className="pill-sm">
              Claim your handle →
            </Pill>
            <MobileMenu />
          </div>
        </nav>
      </div>
    </header>
  );
}
