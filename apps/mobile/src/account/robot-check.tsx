import type { ReactNode } from 'react';
import { SignInCheckProvider } from '@/components/account/sign-in-check';
import { useRelease } from '~/shell/release';

/** Around every screen that asks for a sign-in code. While the check is off it adds nothing. */
export function RobotCheck({ children }: { children: ReactNode }) {
  const siteKey = useRelease()?.signInCheckSiteKey ?? null;
  return (
    <SignInCheckProvider siteKey={siteKey}>{children}</SignInCheckProvider>
  );
}
