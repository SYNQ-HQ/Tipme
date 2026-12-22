import type { ReactNode } from 'react';
import { getSignInSiteKey } from '@/lib/sign-in-check/site-key-api';
import { SignInCheckProvider } from './sign-in-check';

/**
 * Around every page that asks for a sign-in code (isSignInCheckPage lists them for the page policy).
 * While the `sign_in_bot_check` switch is off it adds nothing.
 */
export async function SignInCheckScope({ children }: { children: ReactNode }) {
  const siteKey = await getSignInSiteKey();
  return siteKey ? (
    <SignInCheckProvider siteKey={siteKey}>{children}</SignInCheckProvider>
  ) : (
    children
  );
}
