import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const metadata: Metadata = { title: 'Page not found' };

// Any /dashboard/<unknown> path: the 404 is drawn inside the dashboard (app/dashboard/not-found.tsx)
// so the shell, its tab bar and its theme are there. The site-wide not-found keeps every other path.
export const instant = false;

export default function Missing() {
  notFound();
}
