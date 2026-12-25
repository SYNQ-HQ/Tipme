'use client';
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { useCopyPageLink } from '@/components/share-profile';
import { PubButton, pubButton } from './pub-parts';

/**
 * In place of the tip form while checkout is closed: no pay button anywhere. `announce` is for the
 * form closing itself after a refusal, when the button someone was on has gone.
 */
export function TipsOpenSoon({
  handle,
  name,
  announce = false,
}: {
  handle: string;
  name: string;
  announce?: boolean;
}) {
  const { status, copied, copy } = useCopyPageLink(handle);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (announce) heading.current?.focus();
  }, [announce]);
  return (
    <section className="pub-card" {...(announce ? { role: 'status' } : {})}>
      <h2 ref={heading} {...(announce ? { tabIndex: -1 } : {})}>
        Tips open soon on {name}’s page
      </h2>
      <p className="pub-lede">You can claim your own page while you wait.</p>
      <div className="pub-acts">
        <Link className={pubButton('go')} href="/sign-up">
          Claim your username
        </Link>
        <PubButton onClick={() => void copy()}>
          <NavIcon name={copied ? 'check' : 'share'} />
          {copied ? 'Link copied' : 'Share this page'}
        </PubButton>
      </div>
      <p role="status" className={copied ? 'sr-only' : 'pub-lede'}>
        {status}
      </p>
    </section>
  );
}
