'use client';
import type { AccountantView } from '@tipme/contracts';
import { apiDownload, apiFetch } from '@/lib/session-client';

// An accountant's link to a business's reports (ADR-0028). No account: a code sent to their email opens
// it, and this browser's cookie, which no page can read, keeps it open for 12 hours.

const path = (link: string, rest = '') =>
  `/v1/report-links/${encodeURIComponent(link)}${rest}`;

export const readReportLink = (link: string) =>
  apiFetch<AccountantView>(path(link));
export const sendReportCode = (link: string) =>
  apiFetch<{ sent: true }>(path(link, '/code'), { method: 'POST', body: {} });
export const openReportLink = (link: string, code: string) =>
  apiFetch<{ open: true }>(path(link, '/open'), {
    method: 'POST',
    body: { code },
  });
export const saveReportMonth = (link: string, month: string, name: string) =>
  apiDownload(path(link, `/report.pdf?month=${month}`), name);
