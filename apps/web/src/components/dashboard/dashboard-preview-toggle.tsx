'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { MyDashboardPreview } from '@tipme/contracts';
import {
  previewAnswer,
  previewCookie,
  previewRefreshNeeded,
} from '@/lib/dashboard-preview';
import { apiFetch } from '@/lib/session-client';

const PATH = '/v1/me/dashboard-preview';

/** Keeps (or clears) the ticket in the website's own cookie, for the server's next read. */
function writeTicket(ticket: string | null) {
  document.cookie = previewCookie(
    ticket,
    window.location.protocol === 'https:',
  );
}

/**
 * Preview emails for the new dashboard (owner, 13 Dec 2026). Once signed in, asks the API what this
 * person should see, keeps the cookie in step, and refreshes once if the server drew the other
 * dashboard (a listed person's first visit, or a choice made on another device). Null until then,
 * and for anyone the API says nothing readable about.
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
    void apiFetch<MyDashboardPreview>(PATH).then((result) => {
      const answer = result.ok ? previewAnswer(result.data) : null;
      if (!live || !answer) return;
      setPreview(answer);
      writeTicket(answer.ticket);
      // Once per load: a server that still can't agree (the API down) never loops.
      if (!refreshed.current && previewRefreshNeeded(drawn.current, answer)) {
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
      writeTicket(answer.ticket);
      router.refresh();
      return true;
    },
    [router],
  );

  return { preview, choose };
}

/**
 * "Try the new dashboard (preview)": only for a listed person while the switch is off. In today's
 * dashboard under the top bar, and in the new one's More sheet.
 */
export function DashboardPreviewToggle({
  preview,
  choose,
  className,
}: {
  preview: MyDashboardPreview | null;
  choose: (useNew: boolean) => Promise<boolean>;
  className?: string;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!preview?.canChoose) return null;
  return (
    <div
      className={['dashboard-preview-toggle', className]
        .filter(Boolean)
        .join(' ')}
      data-testid="dashboard-preview-toggle"
    >
      <label className="tip-remember" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={preview.useNew}
          aria-busy={busy}
          aria-describedby={failed ? `${id}-failed` : undefined}
          onChange={(event) => {
            if (busy) return;
            const next = event.target.checked;
            setBusy(true);
            setFailed(false);
            void choose(next).then((ok) => {
              setBusy(false);
              setFailed(!ok);
            });
          }}
        />
        <span>
          Try the new dashboard (preview)
          <small>
            You’re one of a few people trying it while it’s being built. Turn it
            off to go back to today’s dashboard.
          </small>
        </span>
      </label>
      {failed && (
        <p id={`${id}-failed`} className="tm-hint" role="alert">
          That didn’t save. Please try again.
        </p>
      )}
    </div>
  );
}
