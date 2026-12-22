import type { Metadata } from 'next';
import { ConsentView } from './consent-view';
import './consent.css';

// Connect with TipMe (public API step 8, board A6): where an app sends a person to allow it. The page
// is drawn in the browser from the API's check of the link (consent-view.tsx); while the oauth_apps
// switch is off the check answers 404 and the page shows the plain bad-link state.

export const metadata: Metadata = {
  title: 'Connect an app',
  robots: { index: false, follow: false },
};

export default function AuthorizePage() {
  return <ConsentView />;
}
