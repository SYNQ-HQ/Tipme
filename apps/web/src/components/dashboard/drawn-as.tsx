'use client';
import { useRouter } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useTransition,
  type ReactNode,
} from 'react';
import { Skeleton } from '@tipme/ui';

/** Whether the server drew the frame around the page (the dashboard's shell) as the redesign. */
const FrameLook = createContext<boolean | null>(null);

export function FrameDrawnAs({
  redesign,
  children,
}: {
  redesign: boolean;
  children: ReactNode;
}) {
  return <FrameLook.Provider value={redesign}>{children}</FrameLook.Provider>;
}

/**
 * Keeps a dashboard page and its frame in one look (review of the trial, 25 Dec 2026). A link inside the
 * dashboard draws only the new page; the frame stays as it was on the last full load. When the answer
 * changed in between (the toggle on another device, staff moving someone):
 *
 * - a page that has just been opened is held back while both are drawn again, once, in one request;
 * - a page already on screen stays as it is, with whatever is typed or being sent, and the next page
 *   opened makes the change. Pages left are kept hidden (cacheComponents), so coming back to one counts
 *   as opening it.
 */
export function DrawnAs({
  redesign,
  children,
}: {
  redesign: boolean;
  children: ReactNode;
}) {
  const frame = useContext(FrameLook);
  const router = useRouter();
  const [drawing, draw] = useTransition();
  const [tried, setTried] = useState(false);
  const [agreed, setAgreed] = useState<{ page: ReactNode } | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  // Runs again each time a hidden page is shown, and its clean-up each time it is left.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- being shown or hidden is only told to effects
    setOnScreen(true);
    return () => {
      setOnScreen(false);
      setAgreed(null);
      setTried(false);
    };
  }, []);
  const agrees = frame === null || frame === redesign;
  if (onScreen && agrees && agreed?.page !== children)
    setAgreed({ page: children });
  if (agrees && tried) setTried(false);

  const ask = !agrees && !agreed && !tried;
  useEffect(() => {
    if (ask)
      draw(() => {
        setTried(true);
        router.refresh();
      });
  }, [ask, router]);

  if (agrees) return children;
  if (agreed) return agreed.page;
  // Asked once and still apart (the server couldn't be reached): the page rather than nothing.
  if (tried && !drawing) return children;
  return (
    <div className="dashboard-loading">
      <Skeleton label="Loading your dashboard" />
    </div>
  );
}
