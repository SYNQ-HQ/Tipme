'use client';
import Link from 'next/link';
import { lazy, Suspense } from 'react';
import { Button } from '@tipme/ui';
import { QuietScreen } from '@/components/quiet-screen';
import { usePublicSwitches } from '@/components/public-poster/use-poster-switch-on';

// Each is loaded only once its switch is known to be on (its sheet with it).
const BrokePoster = lazy(
  () => import('@/components/public-poster/broke-poster'),
);
const Broke = lazy(() => import('@/components/pub/broke'));

/**
 * Any page that fails unexpectedly: header and footer stay, and the person gets a way back. The
 * reference is the `digest` Next puts on a server failure and writes to the server log with the
 * error itself, so support can find the failure from it. A failure in the browser has none, so
 * none is shown: an id that appears in no log is no use to anyone.
 *
 * The poster screen (the public pages board's E2.1–E2.2) once the web server says the
 * dashboard_poster switch is on (an error boundary has no server read of its own:
 * usePublicSwitches), and the redesigned one (25 Dec 2026) before it once dashboard_redesign is;
 * today's screen until then, and whenever both are off or unreadable.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { poster, redesign } = usePublicSwitches();
  const Screen = redesign ? Broke : BrokePoster;
  const today = (
    <QuietScreen
      title="This page didn’t load."
      action={
        <Button variant="continue" onClick={reset}>
          Try again
        </Button>
      }
      foot={
        <>
          {error.digest && <span>Reference: {error.digest}</span>}
          <Link className="text-link" href="/">
            Go to TipMe
          </Link>
        </>
      }
    >
      <p>
        It’s a problem on our side. Try again in a moment. If you were sending a
        tip, nothing was charged without your confirmation.
      </p>
    </QuietScreen>
  );
  if (!poster && !redesign) return today;
  return (
    <Suspense fallback={today}>
      <Screen kind="page" digest={error.digest} reset={reset} />
    </Suspense>
  );
}
