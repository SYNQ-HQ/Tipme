import type { Metadata } from 'next';
import { Connect } from '@/components/pub/connect';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { ConsentView } from './consent-view';
import './consent.css';

// Connect with TipMe (public API step 8, board A6): where an app sends a person to allow it. The page
// is drawn in the browser from the API's check of the link (consent-view.tsx); while the oauth_apps
// switch is off the check answers 404 and the page shows the plain bad-link state.

export const metadata: Metadata = {
  title: 'Connect an app',
  robots: { index: false, follow: false },
};

// The page waits for the dashboard_redesign switch (kept 15 seconds per web instance), so it is
// rendered for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

/** The redesign (25 Dec 2026) while its switch is on; today's page otherwise, and on a failed read. */
export default async function AuthorizePage() {
  return (await getPublicRedesignOn()) ? <Connect /> : <ConsentView />;
}
