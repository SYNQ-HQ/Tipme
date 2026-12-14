'use client';
import { useState, type FormEvent } from 'react';
import {
  SUPPORT_BODY_LIMIT,
  type MySupportRequest,
  type SupportTopic,
} from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { apiFetch } from '@/lib/session-client';

/**
 * Get help's state and send, as today's page and the poster's both use them: the requests read, the
 * topic and text, the checks (empty, over the limit) and the words for a refusal (owner default
 * ruling 7: a request goes to TipMe's staff queue; no response time is promised).
 */
export function useHelp() {
  const mine = usePanel<{
    requests: MySupportRequest[];
    proLine: string | null;
  }>('/v1/me/support');
  const [topic, setTopic] = useState<SupportTopic>('withdrawal');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const length = [...body.trim()].length;

  /** Sends the request; true when it went (and the list was read again). */
  const send = async (): Promise<boolean> => {
    setError('');
    setStatus('');
    if (length === 0) {
      setError('Tell us what happened.');
      return false;
    }
    if (length > SUPPORT_BODY_LIMIT) {
      setError(`Please keep it under ${SUPPORT_BODY_LIMIT} characters.`);
      return false;
    }
    setBusy(true);
    const result = await apiFetch('/v1/me/support', {
      method: 'POST',
      body: { topic, body },
    });
    setBusy(false);
    if (result.ok) {
      setBody('');
      setStatus('Sent. TipMe support will reply by email.');
      await mine.reload();
      return true;
    }
    setError(
      result.code === 'SUPPORT_TOO_MANY_OPEN'
        ? 'You have 3 requests waiting. We’ll answer those first.'
        : 'We couldn’t send it. Please try again.',
    );
    return false;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await send();
  };

  return {
    mine,
    topic,
    setTopic,
    body,
    setBody,
    status,
    error,
    busy,
    length,
    send,
    submit,
  };
}
