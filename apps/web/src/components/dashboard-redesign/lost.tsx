'use client';
import Link from 'next/link';
import { useState } from 'react';
import { squeezeWords } from '@/lib/redesign-extras';
import { HeartButton } from './heart-button';

/** The dashboard's lost page (approved on the review board, 24 Dec 2026). */
export function RedesignLost() {
  const [count, setCount] = useState(0);
  return (
    <section className="dr-lost">
      <HeartButton mood="wonder" onSqueeze={setCount} />
      <p className="dr-lost__count" role="status">
        {squeezeWords(count)}
      </p>
      <h1>We can’t find that page</h1>
      <p>
        The link may be old. Your money and your tips are right where you left
        them.
      </p>
      <div className="dr-acts dr-acts--middle">
        <Link className="dr-btn dr-btn--white" href="/dashboard">
          Go home
        </Link>
        <Link className="dr-btn dr-btn--ground" href="/dashboard/tips">
          See my tips
        </Link>
      </div>
    </section>
  );
}
