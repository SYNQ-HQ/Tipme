'use client';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { apiFetch } from '@/lib/session-client';
import { isAccountantsEmail } from '@/lib/unsubscribe-link';

// Named as the settings page names them.
export const UNSUBSCRIBE_NAMES: Record<string, string> = {
  tip_received: 'emails about each tip',
  weekly_report: 'weekly report emails',
  milestone: 'milestone emails',
  announcement: 'news and announcements',
  member_update: 'greetings, tips and updates',
  accountant_report_ready: 'the email on the 1st',
};

/** What a kind of email is called, or the words for any other kind. */
export const unsubscribedName = (type: string) =>
  UNSUBSCRIBE_NAMES[type] ?? 'guides and suggestions';

/** How the one button shows a press: started, cleared on an answer, or refused (a retry). */
export type UnsubscribeKey = {
  pending: boolean;
  start: () => void;
  clear: () => void;
  failed: () => void;
};

/**
 * Turning off one kind of email from the link in it (POST /v1/mail/unsubscribe). Asks first: mail
 * scanners open every link, and opening this one must change nothing. Shared by today's card
 * (UnsubscribeConfirm) and the poster page (UnsubscribePoster); each draws the press its own way
 * through `key`.
 */
export function useUnsubscribe(key: UnsubscribeKey) {
  const token = useSearchParams().get('t') ?? '';
  const [state, setState] = useState<'ask' | 'done' | 'invalid'>(
    token ? 'ask' : 'invalid',
  );
  const [type, setType] = useState('');
  const turnOff = async () => {
    if (key.pending) return;
    key.start();
    const result = await apiFetch<{ type: string }>(
      `/v1/mail/unsubscribe?t=${encodeURIComponent(token)}`,
      { method: 'POST', body: {} },
    );
    if (result.ok) {
      key.clear();
      setType(result.data.type);
      setState('done');
    } else if (result.code === 'UNSUBSCRIBE_INVALID') {
      key.clear();
      setState('invalid');
    } else key.failed();
  };
  /** Sent to a business's accountant, who has no TipMe account or settings. */
  return { state, type, turnOff, accountant: isAccountantsEmail(token) };
}
