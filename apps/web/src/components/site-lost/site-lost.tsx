'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { missingHandle } from '@/lib/missing-handle';
import { squeezeWords } from '@/lib/redesign-extras';
import '@/components/heart/heart.css';
import './site-lost.css';

// The website's lost page (approved on the review board, 24 Dec 2026), behind the dashboard_redesign
// switch. Only the root not-found loads this module, and only once the switch is known to be on, so
// its sheets are never linked on a page that doesn't show it. The site's own header and footer stay.
export default function SiteLost() {
  const handle = missingHandle(usePathname());
  const [count, setCount] = useState(0);
  return (
    <main id="main" tabIndex={-1} className="site-lost">
      <HeartButton mood="wonder" onSqueeze={setCount} />
      <p className="site-lost__count" role="status">
        {squeezeWords(count)}
      </p>
      <h1>{handle ? `We can’t find @${handle}` : 'We can’t find that page'}</h1>
      <p>
        {handle
          ? 'Check the link, or ask them for their TipMe link.'
          : 'Check the link, or ask the person for their TipMe link or QR code.'}
      </p>
      <div className="site-lost__acts">
        <Link className="site-lost__home" href="/">
          Go to TipMe
        </Link>
        <Link className="site-lost__own" href="/sign-up">
          Get your own page
        </Link>
      </div>
    </main>
  );
}
