import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { ErrorScreen } from './error-screen';

export const metadata: Metadata = {
  title: 'Error screens',
  robots: { index: false, follow: false },
};

export const instant = false;

/**
 * Test copies only, as /dev/crash: the error screens a test can't cause for real (a person's
 * page failing on the server, the whole frame failing), drawn alone for their checks and photos
 * (the public pages board's E2.3 and E2.4). `?kind=person` or `?kind=global`, in the
 * redesign for a browser that has it. A 404 in a production
 * build unless NEXT_PUBLIC_PRETEND_DELIVERY=on.
 */
export default async function ErrorScreensPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string }>;
}) {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PUBLIC_PRETEND_DELIVERY !== 'on'
  )
    notFound();
  await connection();
  const { kind } = await searchParams;
  return (
    <ErrorScreen
      kind={kind === 'global' ? 'global' : 'person'}
      redesign={await getPublicRedesignOn()}
    />
  );
}
