'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MyDashboardPreview } from '@tipme/contracts';
import {
  previewAnswer,
  previewCookieAction,
  previewRefreshNeeded,
  previewToggleShown,
} from '@/lib/dashboard-preview';
import { apiFetch } from '@/lib/session-client';
import { DashboardPreviewSwitch } from './dashboard-preview-switch';

const PATH = '/v1/me/dashboard-preview';
/** The website's own route: it alone sets the HttpOnly cookie (security review M3). */
const COOKIE_ROUTE = '/api/dashboard-preview';

/**
 * Keeps (or clears) the ticket in the website's own HttpOnly cookie, for the server's next read.
 * False when the route didn't answer: the server then keeps drawing what it drew.
 */
export async function keepPreviewTicket(
  ticket: string | null,
): Promise<boolean> {
  try {
    const response = await fetch(COOKIE_ROUTE, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', 'x-tipme-csrf': '1' },
      body: JSON.stringify({ ticket }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Preview emails for the new dashboard (owner, 13 Dec 2026). Once signed in, asks the API what this
 * person should see, keeps the cookie in step (renewing a listed person's ticket on each visit), and
 * refreshes once if the server drew the other dashboard (a listed person's first visit, a choice
 * made on another device, or someone else's ticket left in this browser). Null until then, and for
 * anyone the API says nothing readable about.
 */
export function useDashboardPreview(
  signedIn: boolean,
  serverOn: boolean,
): {
  preview: MyDashboardPreview | null;
  choose: (useNew: boolean) => Promise<boolean>;
} {
  const router = useRouter();
  const [preview, setPreview] = useState<MyDashboardPreview | null>(null);
  const refreshed = useRef(false);
  // The server's latest drawing, read when an answer arrives (not a reason to ask again).
  const drawn = useRef(serverOn);
  useEffect(() => {
    drawn.current = serverOn;
  }, [serverOn]);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void apiFetch<MyDashboardPreview>(PATH).then(async (result) => {
      const answer = result.ok ? previewAnswer(result.data) : null;
      if (!live || !answer) return;
      setPreview(answer);
      const action = previewCookieAction(drawn.current, answer);
      if (action !== 'none')
        await keepPreviewTicket(action === 'set' ? answer.ticket : null);
      // Once per load: a server that still can't agree (the API down) never loops.
      if (
        live &&
        !refreshed.current &&
        previewRefreshNeeded(drawn.current, answer)
      ) {
        refreshed.current = true;
        router.refresh();
      }
    });
    return () => {
      live = false;
    };
  }, [signedIn, router]);

  const choose = useCallback(
    async (useNew: boolean) => {
      const result = await apiFetch<MyDashboardPreview>(PATH, {
        method: 'PUT',
        body: { useNew },
      });
      const answer = result.ok ? previewAnswer(result.data) : null;
      if (!answer) return false;
      setPreview(answer);
      if (!(await keepPreviewTicket(answer.ticket))) return false;
      router.refresh();
      return true;
    },
    [router],
  );

  return { preview, choose };
}

/**
 * The toggle where it belongs: only for a listed person with a page while the switch is off. In
 * today's dashboard under the top bar, and in the new one's More sheet.
 */
export function DashboardPreviewToggle({
  preview,
  hasProfile,
  choose,
  className,
}: {
  preview: MyDashboardPreview | null;
  hasProfile: boolean;
  choose: (useNew: boolean) => Promise<boolean>;
  className?: string;
}) {
  if (!preview || !previewToggleShown(preview, hasProfile)) return null;
  return (
    <DashboardPreviewSwitch
      useNew={preview.useNew}
      choose={choose}
      className={className}
    />
  );
}
