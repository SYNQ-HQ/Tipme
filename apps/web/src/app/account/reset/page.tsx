import type { Metadata } from 'next';
import { ResetFlow } from './reset-flow';
import './reset.css';

// The person's reset link (spec 2026-11-27 §5.4): `/account/reset#r=<token>`. The token is in the
// fragment, so this page is the same for everyone and the server never sees it.
export const metadata: Metadata = {
  title: 'Reset your page',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function AccountResetPage() {
  return <ResetFlow />;
}
