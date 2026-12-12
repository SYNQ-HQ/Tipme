import Link from 'next/link';

/** The home page's footer: the same four links as the shared one, as relative paths. */
export function Footer() {
  return (
    <div className="wrap">
      <footer>
        <div>© 2026 TipMe.</div>
        <nav aria-label="Footer">
          <Link href="/#our-promise">Our promise</Link>
          <Link href="/careers">Careers</Link>
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
        </nav>
      </footer>
    </div>
  );
}
