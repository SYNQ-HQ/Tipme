'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MyDashboardPreview, MyDashboardTrial } from '@tipme/contracts';
import {
  previewAnswer,
  previewCookieAction,
  previewRefreshNeeded,
  previewToggleShown,
  trialAnswer,
} from '@/lib/dashboard-preview';
import type { RedesignDrawnBy } from '@/lib/dashboard-redesign';
import { keepPreviewTicket, keepTrialTicket } from '@/lib/dashboard-tickets';
import {
  trialCookieAction,
  trialRefreshNeeded,
  trialSwitchWords,
} from '@/lib/dashboard-trial';
import { midTask } from '@/lib/mid-task';
import { apiFetch } from '@/lib/session-client';
import { DashboardPreviewSwitch } from './dashboard-preview-switch';

const PATH = '/v1/me/dashboard-preview';
const TRIAL_PATH = '/v1/me/dashboard-trial';

/**
 * Preview emails for the new dashboard (owner, 13 Dec 2026). Once signed in, asks the API what this
 * person should see, keeps the cookie in step (renewing a listed person's ticket on each visit), and
 * refreshes once if the server drew the other dashboard (a listed person's first visit, a choice
 * made on another device, or someone else's ticket left in this browser). Null until then, and for
 * anyone the API says nothing readable about.
 *
 * The same answer carries the redesigned dashboard's trial (25 Dec 2026) for someone in its new group:
 * its own cookie and choice, and one refresh between the two.
 */
export function useDashboardPreview(
  signedIn: boolean,
  serverOn: boolean,
  /** Why the server drew the redesigned dashboard, if it did. */
  redesignBy: RedesignDrawnBy,
  /** This browser holds a trial ticket, in use or not. */
  trialTicket: boolean,
): {
  preview: MyDashboardPreview | null;
  choose: (useNew: boolean) => Promise<boolean>;
  chooseTrial: (useNew: boolean) => Promise<boolean>;
  /** The trial's question card was answered or put away: gone at once, wherever Home is drawn. */
  putCardAway: () => void;
} {
  const router = useRouter();
  const [preview, setPreview] = useState<MyDashboardPreview | null>(null);
  const refreshed = useRef(false);
  // The server's latest drawing, read when an answer arrives (not a reason to ask again).
  const drawn = useRef({ poster: serverOn, redesignBy, trialTicket });
  useEffect(() => {
    drawn.current = { poster: serverOn, redesignBy, trialTicket };
  }, [serverOn, redesignBy, trialTicket]);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void apiFetch<MyDashboardPreview>(PATH).then(async (result) => {
      const answer = result.ok ? previewAnswer(result.data) : null;
      if (!live || !answer) return;
      setPreview(answer);
      const action = previewCookieAction(drawn.current.poster, answer);
      const trial = trialCookieAction(drawn.current.trialTicket, answer);
      await Promise.all([
        action !== 'none' &&
          keepPreviewTicket(action === 'set' ? answer.ticket : null),
        trial !== 'none' && keepTrialTicket(answer.trial?.ticket ?? null),
      ]);
      // Once per load: a server that still can't agree (the API down) never loops. Not over somebody
      // already typing or in a sheet (a withdrawal): the next page they open is drawn right.
      if (
        live &&
        !refreshed.current &&
        !midTask(document) &&
        (previewRefreshNeeded(drawn.current.poster, answer) ||
          trialRefreshNeeded(drawn.current.redesignBy, answer))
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

  const chooseTrial = useCallback(
    async (useNew: boolean) => {
      const result = await apiFetch<MyDashboardTrial>(TRIAL_PATH, {
        method: 'PUT',
        body: { useNew },
      });
      const trial = result.ok ? trialAnswer(result.data) : null;
      if (!trial) return false;
      setPreview((answer) => answer && { ...answer, trial });
      if (!(await keepTrialTicket(trial.ticket))) return false;
      router.refresh();
      return true;
    },
    [router],
  );

  const putCardAway = useCallback(
    () =>
      setPreview((answer) => {
        if (!answer?.feedback) return answer;
        const { feedback: _, ...rest } = answer;
        return rest;
      }),
    [],
  );

  return { preview, choose, chooseTrial, putCardAway };
}

/**
 * The toggle where it belongs: only for a listed person with a page while the switch is off. In
 * today's dashboard under the top bar, and in the new one's More sheet. Someone in the redesigned
 * dashboard's new group has that choice there instead (any login: a business's own screens are
 * redesigned too): two switches both called the new dashboard would say nothing.
 */
export function DashboardPreviewToggle({
  preview,
  hasProfile,
  choose,
  chooseTrial,
  className,
}: {
  preview: MyDashboardPreview | null;
  hasProfile: boolean;
  choose: (useNew: boolean) => Promise<boolean>;
  chooseTrial: (useNew: boolean) => Promise<boolean>;
  className?: string;
}) {
  if (preview?.trial)
    return (
      <DashboardPreviewSwitch
        useNew={preview.trial.useNew}
        choose={chooseTrial}
        className={className}
        words={trialSwitchWords(preview.trial.useNew)}
      />
    );
  if (!preview || !previewToggleShown(preview, hasProfile)) return null;
  return (
    <DashboardPreviewSwitch
      useNew={preview.useNew}
      choose={choose}
      className={className}
    />
  );
}
