'use client';
import { useEffect, useRef, useState } from 'react';
import { stopRecognition } from '@/lib/api-client';
import { dropSupporterKey } from '@/lib/supporter-keys';

// "Stop {name} recognising me" (repeat supporters): its request, its states and the focus on the
// done line, shared by today's choice (recognition-choice.tsx) and the poster receipt (the public
// board's R1, 16 Dec 2026), moved out of recognition-choice.tsx unchanged.

export function useRecognitionChoice<T extends HTMLElement>(
  tipId: string,
  token: string,
  handle: string,
) {
  const [state, setState] = useState<'idle' | 'pending' | 'done' | 'failed'>(
    'idle',
  );
  const doneLine = useRef<T>(null);

  useEffect(() => {
    if (state === 'done') doneLine.current?.focus();
  }, [state]);

  const stop = async () => {
    if (state === 'pending') return;
    setState('pending');
    const result = await stopRecognition(tipId, token);
    if (!result.ok) {
      setState('failed');
      return;
    }
    // The next tip to this recipient starts afresh: this browser's key for them goes too.
    try {
      dropSupporterKey(localStorage, handle);
    } catch {
      // No storage: nothing kept to drop.
    }
    setState('done');
  };

  return { state, doneLine, stop };
}
