'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  NOTIFICATION_PREFS_CHANGED,
  type NotificationPrefsView,
} from '@tipme/contracts';
import { useSavedPrefs } from '@/app/dashboard/settings/sections/notifications';
import { useMomentsOn } from '@/components/dashboard-poster/device-prefs';
import { emailPrefKeys, type EmailPrefKey } from '@/lib/notification-prefs';
import { alertsLine } from '@/lib/redesign-settings';
import { useReferralConfig } from '@/lib/referral-client';
import { apiFetch } from '@/lib/session-client';
import { Bone } from './parts';
import { Problem, Switch } from './settings-parts';

const EMAILS: Record<EmailPrefKey, string> = {
  tipEmails: 'Each tip',
  weeklyReports: 'My weekly report',
  milestones: 'Milestones and rewards',
  referralSummaryEmails: 'Daily referral summary',
  guideEmails: 'Guides for getting started',
  updateEmails: 'Greetings, tips and updates',
  newsEmails: 'News from TipMe',
};

/**
 * The notification choices, saved as each switch is tapped. The API takes the whole set, so taps are
 * sent one after another, each over what was last saved: two quick taps never undo each other.
 */
export function useAlerts(
  say: (words: string) => void,
  /** Which emails are listed: a login with no page has fewer. */
  keysFor: typeof emailPrefKeys = emailPrefKeys,
) {
  const [saved, setSaved, failed, reload] = useSavedPrefs();
  const keys = keysFor(useReferralConfig() !== null);
  const [edits, setEdits] = useState<Partial<NotificationPrefsView>>({});
  const [problem, setProblem] = useState('');
  const latest = useRef(saved);
  useEffect(() => {
    latest.current = saved;
  }, [saved]);
  const waiting = useRef<Partial<NotificationPrefsView>>({});
  const sending = useRef(false);
  const prefs = saved && { ...saved, ...edits };

  const change = async (key: keyof NotificationPrefsView, on: boolean) => {
    waiting.current = { ...waiting.current, [key]: on };
    setEdits(waiting.current);
    setProblem('');
    if (sending.current) return;
    sending.current = true;
    while (latest.current && Object.keys(waiting.current).length > 0) {
      const sent = waiting.current;
      const result = await apiFetch<NotificationPrefsView>(
        '/v1/me/notification-preferences',
        { method: 'PUT', body: { ...latest.current, ...sent } },
      );
      if (!result.ok) {
        // The switches go back to what is saved.
        waiting.current = {};
        setProblem('We couldn’t save that. Please try again.');
        break;
      }
      latest.current = result.data;
      setSaved(result.data);
      if (waiting.current === sent) waiting.current = {};
      // The bell and the tip moment read the choices again (same tab).
      window.dispatchEvent(new Event(NOTIFICATION_PREFS_CHANGED));
      say('Saved');
    }
    sending.current = false;
    setEdits(waiting.current);
  };
  return {
    prefs,
    keys,
    problem,
    failed,
    reload,
    change,
    /** Empty until they are read. */
    line: prefs
      ? alertsLine(
          keys.map((key) => prefs[key]),
          prefs.tipSound,
        )
      : '',
  };
}

type Alerts = ReturnType<typeof useAlerts>;

/** The emails that can be switched off, under a line on those that can't. */
export function EmailsPanel({
  alerts: { prefs, keys, problem, failed, reload, change },
  children,
}: {
  alerts: Alerts;
  children: ReactNode;
}) {
  return (
    <div className="dr-panel">
      <h2>Emails</h2>
      <p className="dr-soft">{children}</p>
      {prefs ? (
        keys.map((key) => (
          <Switch
            key={key}
            title={EMAILS[key]}
            on={prefs[key]}
            onChange={(on) => void change(key, on)}
          />
        ))
      ) : failed ? (
        <div role="alert">
          <p className="dr-soft">We couldn’t load your choices.</p>
          <button
            type="button"
            className="dr-btn dr-btn--black"
            onClick={() => void reload()}
          >
            Try again
          </button>
        </div>
      ) : (
        <div className="dr-bones" role="status">
          <span className="sr-only">Loading your choices</span>
          <Bone height={52} />
        </div>
      )}
      <Problem text={problem} />
    </div>
  );
}

export function SettingsAlerts({ alerts }: { alerts: Alerts }) {
  const { prefs, change } = alerts;
  const [moments, setMoments] = useMomentsOn();
  if (!prefs && !alerts.failed)
    return (
      <div className="dr-panel dr-bones" role="status">
        <span className="sr-only">Loading your notifications</span>
        <Bone height={26} width="40%" />
        <Bone height={52} />
        <Bone height={52} />
        <Bone height={52} />
      </div>
    );
  return (
    <div className="dr-two">
      <EmailsPanel alerts={alerts}>
        Sign-in codes, security, bank changes and withdrawals are always
        emailed.
      </EmailsPanel>
      <div className="dr-panel">
        <h2>When a tip arrives</h2>
        {prefs && (
          <>
            <Switch
              title="Play a sound"
              small="Once, softly, when TipMe is open in a tab you’re not looking at."
              on={prefs.tipSound}
              onChange={(on) => void change('tipSound', on)}
            />
            <Switch
              title="Hide the name, note and amount"
              small="For shared screens and shop counters. Tips still shows everything."
              on={prefs.hideTipDetailsInPopups}
              onChange={(on) => void change('hideTipDetailsInPopups', on)}
            />
          </>
        )}
        <Switch
          title="Show the full-screen moment"
          small="On this device only."
          on={moments}
          onChange={setMoments}
        />
      </div>
    </div>
  );
}
