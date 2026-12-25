'use client';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/session-client';

/**
 * Whether Page Studio is open to this person: `GET /v1/me/studio` answers 404 while the
 * `page_studio` switch is off (as Settings' Studio entry reads it). Off until it answers.
 */
export function useStudioOn(plan: string | undefined): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let current = true;
    void apiFetch<{ access?: string }>('/v1/me/studio').then((result) => {
      if (current) setOn(result.ok && result.data.access === 'edit');
    });
    return () => {
      current = false;
    };
  }, [plan]);
  return on;
}
