import { ActionLink } from '@tipme/ui';
import { QuietScreen } from './quiet-screen';

/**
 * A page staff reset that isn't set up again yet (spec 2026-11-27 §7.3, owner decided). Only the
 * handle, which was public and is on printed QR codes: no name, photo, tip form or links.
 */
export function PageNotSetUp({ handle }: { handle: string }) {
  return (
    <QuietScreen
      title={`@${handle} isn't set up yet`}
      action={
        <ActionLink variant="continue" href="/">
          Go to TipMe
        </ActionLink>
      }
    >
      <p>Check back soon.</p>
    </QuietScreen>
  );
}
