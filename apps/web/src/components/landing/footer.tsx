import Link from 'next/link';

/**
 * The footer of the home page and of the website pages in its look (components/site): the apps
 * that are coming, the company that runs TipMe, and the links about TipMe as relative paths.
 */
export function Footer() {
  return (
    <div className="wrap">
      <footer>
        <div className="footapps">
          <p>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <rect x="6.5" y="2.5" width="11" height="19" rx="3" />
              <path d="M10.5 18.5h3" strokeLinecap="round" />
            </svg>
            TipMe for iPhone and Android
          </p>
          <span className="soontag">Coming soon</span>
        </div>
        <div>© 2027 TipMe, run by SYNQ REPUBLIC LIMITED</div>
        <nav aria-label="Footer">
          <Link href="/careers">Careers</Link>
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
        </nav>
      </footer>
    </div>
  );
}
