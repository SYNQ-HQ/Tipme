import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { BrowserCrash } from './browser-crash';

export const metadata: Metadata = {
  title: 'Crash',
  robots: { index: false, follow: false },
};

export const instant = false;

/**
 * Test copies only, as /dev/crash: a page that fails in the browser after it loads, so the error
 * screen without a reference (a browser failure has no server digest) can be tested in a
 * production build. A 404 in a production build unless NEXT_PUBLIC_PRETEND_DELIVERY=on.
 */
export default async function BrowserCrashPage() {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PUBLIC_PRETEND_DELIVERY !== 'on'
  )
    notFound();
  await connection();
  return <BrowserCrash />;
}
