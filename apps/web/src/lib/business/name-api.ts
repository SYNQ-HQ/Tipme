'use client';
import type { BusinessNameState } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';

// Business Pro's new names (ADR-0030). Both answer with where the name stands now.

const path = (businessId: string, rest = '') =>
  `/v1/me/businesses/${encodeURIComponent(businessId)}/name-changes${rest}`;

export const askNewName = (businessId: string, name: string) =>
  apiFetch<BusinessNameState>(path(businessId), {
    method: 'POST',
    body: { name },
  });

export const cancelNewName = (businessId: string, changeId: string) =>
  apiFetch<BusinessNameState>(
    path(businessId, `/${encodeURIComponent(changeId)}/cancel`),
    { method: 'POST' },
  );
