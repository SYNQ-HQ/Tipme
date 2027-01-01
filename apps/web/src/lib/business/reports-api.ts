'use client';
import { useEffect, useState } from 'react';
import type {
  BusinessAccountant,
  BusinessReportAnswer,
  BusinessReportQuery,
} from '@tipme/contracts';
import { apiDownload, apiFetch } from '@/lib/session-client';

// Business Pro's reports (ADR-0027): a month, three months or a year, its two files, and the email.

const path = (businessId: string, rest = '') =>
  `/v1/me/businesses/${encodeURIComponent(businessId)}/report${rest}`;
const search = ({ period, month }: BusinessReportQuery) =>
  `?${new URLSearchParams({ period, ...(month ? { month } : {}) })}`;

export const downloadReport = (
  businessId: string,
  query: BusinessReportQuery,
  kind: 'pdf' | 'xlsx',
  filename: string,
) => apiDownload(path(businessId, `.${kind}${search(query)}`), filename);

export type Reports = ReturnType<typeof useReports>;

/** Reads only while `wanted`. `answer` is undefined while it loads and null when it didn't. */
export function useReports(businessId: string, wanted: boolean) {
  const [query, setQuery] = useState<BusinessReportQuery>({ period: 'month' });
  const [attempt, setAttempt] = useState(0);
  const key = `${businessId}${search(query)}&${attempt}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    answer: BusinessReportAnswer | null;
  } | null>(null);
  const [newest, setNewest] = useState<BusinessReportAnswer | null>(null);
  const [emailMe, setEmailMe] = useState<boolean | null>(null);
  const [accountant, setAccountant] = useState<BusinessAccountant | null>(null);
  const need = wanted && loaded?.key !== key;
  useEffect(() => {
    if (!need) return;
    let live = true;
    void apiFetch<BusinessReportAnswer>(path(businessId, search(query))).then(
      (result) => {
        if (!live) return;
        setLoaded({ key, answer: result.ok ? result.data : null });
        if (!result.ok) return;
        setEmailMe(result.data.emailMe);
        setAccountant(result.data.accountant);
        if (query.period === 'month' && !result.data.report?.newer)
          setNewest(result.data);
      },
    );
    return () => {
      live = false;
    };
  }, [need, key, businessId, query]);
  return {
    query,
    ask: setQuery,
    answer: loaded?.key === key ? loaded.answer : undefined,
    /** The newest month's, for the line in the list. */
    newest,
    retry: () => setAttempt((n) => n + 1),
    emailMe,
    /** Shows the choice at once; puts it back and answers false when it wasn't saved. */
    async saveEmailMe(on: boolean): Promise<boolean> {
      setEmailMe(on);
      const result = await apiFetch(path(businessId, '/email'), {
        method: 'PATCH',
        body: { on },
      });
      if (!result.ok) setEmailMe(!on);
      return result.ok;
    },
    accountant,
    /** Adds them, or puts another in their place. Null removes them, and their link stops. */
    async saveAccountant(email: string | null) {
      const result = await apiFetch<{ accountant: BusinessAccountant | null }>(
        path(businessId, '/accountant'),
        email === null
          ? { method: 'DELETE' }
          : { method: 'PUT', body: { email } },
      );
      if (result.ok) setAccountant(result.data.accountant);
      return result;
    },
  };
}
