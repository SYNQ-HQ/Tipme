'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ProfileReportReason } from '@tipme/contracts';
import { useKeyResult } from '@tipme/ui';
import { reportPage } from '@/lib/api-client';

export const REPORT_REASONS: { value: ProfileReportReason; label: string }[] = [
  { value: 'impersonation', label: 'Pretending to be someone else' },
  { value: 'scam', label: 'A scam or fraud' },
  { value: 'abusive', label: 'Abusive or hateful' },
  { value: 'other', label: 'Something else' },
];

/** Reporting a page (PR-013), apart from how it looks: the reason, sending it, and what came back. */
export function useReport(handle: string) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ProfileReportReason>('impersonation');
  const [done, setDone] = useState(false);
  // A small refusal of one click: the Send key says it (Concept B), the reason is one plain line.
  const key = useKeyResult({ onRetry: () => void send() });
  const thanks = useRef<HTMLParagraphElement>(null);
  // The form disappears once sent: keyboard focus moves to the confirmation, not the page top.
  useEffect(() => {
    if (done) thanks.current?.focus();
  }, [done]);
  const send = async () => {
    if (key.pending) return;
    key.start();
    const result = await reportPage(handle, reason);
    if (result.ok) {
      key.clear();
      setDone(true);
    } else key.failed({ label: 'Not sent', retryLabel: 'Try again' });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send();
  };
  return { open, setOpen, reason, setReason, done, key, thanks, submit };
}
