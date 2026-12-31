'use client';
import { useEffect, useState } from 'react';
import type { OpsTrialFeedback } from '@tipme/contracts';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { TRIAL_ABOUT_NAME, TRIAL_GROUP_NAME } from '@/lib/dashboard-trial';
import { when } from '@/lib/ops-client';
import { opsFetch } from '@/lib/ops-staff-api';
import {
  EASE_CHOICES,
  HARD_CHOICES,
  EASIER_CHOICES,
  askedLine,
  countLine,
} from '@/lib/trial-feedback';

const ask = () =>
  opsFetch<OpsTrialFeedback>('/v1/ops/switches/dashboard-trial/feedback');

/**
 * What the trial's people said (owner, 25 Dec 2026): how easy each dashboard was and what was hard on
 * it, which one is easier, then their own words. Read on its own (`switches.manage`), when the list is.
 */
export function DashboardTrialFeedback({
  people,
}: {
  /** How many are listed: read again when it changes, as the last result is out of them. */
  people: number;
}) {
  const [read, setRead] = useState<OpsTrialFeedback | null>(null);
  const [failed, setFailed] = useState(false);
  const take = (answer: Awaited<ReturnType<typeof ask>>) => {
    setFailed(!answer.ok);
    if (answer.ok) setRead(answer.data);
  };
  useEffect(() => {
    let live = true;
    void ask().then((answer) => {
      if (live) take(answer);
    });
    return () => {
      live = false;
    };
  }, [people]);

  return (
    <div
      className="ops-switch-row__preview ops-trial-answers"
      data-testid="dashboard-trial-feedback"
    >
      <h3>What people said</h3>
      {failed && !read && (
        <LoadFailed
          title="We couldn’t load the answers"
          onRetry={async () => take(await ask())}
        />
      )}
      {read && (
        <>
          <p className="tm-hint">
            Each answer counts under what was on screen when it was sent: a
            dashboard, or the phone app. “Asked, no answer” includes “Not now”.
            The old group is never asked which one is easier.
          </p>
          {read.dashboards.map((one) => (
            <div
              key={one.dashboard}
              data-testid={`trial-said-${one.dashboard}`}
            >
              <h4>{TRIAL_GROUP_NAME[one.dashboard]}</h4>
              <p>How easy: {countLine(EASE_CHOICES, one.ease)}</p>
              <p>What was hard: {countLine(HARD_CHOICES, one.hard)}</p>
              <p>
                In the {one.dashboard} group: {askedLine(one.group)}
              </p>
            </div>
          ))}
          <div data-testid="trial-said-app">
            <h4>{TRIAL_ABOUT_NAME.app}</h4>
            <p>How easy: {countLine(EASE_CHOICES, read.app.ease)}</p>
            <p>What was hard: {countLine(HARD_CHOICES, read.app.hard)}</p>
          </div>
          <div data-testid="trial-said-easier">
            <h4>Which one is easier to use?</h4>
            <p>{countLine(EASIER_CHOICES, read.easier)}</p>
            <p>Both groups: {askedLine(read.easier)}</p>
          </div>
          <h4>Comments: {read.comments.length}</h4>
          {read.comments.length > 0 && (
            <ul className="ops-list" data-testid="trial-comments">
              {read.comments.map((item) => (
                <li key={item.id}>
                  <strong>{item.email}</strong> · {when(item.answeredAt)}
                  <br />
                  <span className="tm-hint">
                    {TRIAL_ABOUT_NAME[item.dashboard]} on screen,{' '}
                    {item.group === 'new' ? 'new' : 'old'} group,{' '}
                    {item.card === 'three'
                      ? 'what should we change'
                      : 'which one is easier'}
                  </span>
                  <br />
                  <span className="ops-trial-said">{item.comment}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
