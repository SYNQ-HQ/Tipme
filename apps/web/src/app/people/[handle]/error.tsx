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
 * A person's page that failed. The poster screen (the public pages board's E2.3) once the web
 * server says the dashboard_poster switch is on (usePublicSwitches), and the redesigned
 * one before it once dashboard_redesign is; today's screen until then, and whenever both are off or
 * unreadable.
 */
export default function ProfileError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { poster, redesign } = usePublicSwitches();
  const Screen = redesign ? Broke : BrokePoster;
  const today = (
    <QuietScreen
      title="Let’s try that again"
      action={
        <Button variant="continue" onClick={reset}>
          Try again
        </Button>
      }
      foot={
        <Link className="text-link" href="/">
          Back to TipMe
        </Link>
      }
    >
      <p>
        We couldn’t load this page. No appreciation has been sent, so nothing is
        lost.
      </p>
    </QuietScreen>
  );
  if (!poster && !redesign) return today;
  return (
    <Suspense fallback={today}>
      <Screen kind="person" reset={reset} />
    </Suspense>
  );
}
