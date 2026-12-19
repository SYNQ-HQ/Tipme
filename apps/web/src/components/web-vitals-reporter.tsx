'use client';
import { useReportWebVitals } from 'next/web-vitals';
import { reportVital } from '@/lib/analytics';
import { shouldReportWebVitals } from '@/lib/analytics-core';
import { isEmbedPath } from '@/lib/embed/embed-path';

/** Sends real-user web vitals (PR-011) under the same consent rules as other analytics. */
export function WebVitalsReporter() {
  useReportWebVitals((metric) => {
    // The tip button's frame sends nothing (public API step 7).
    if (isEmbedPath(window.location.pathname)) return;
    if (
      shouldReportWebVitals(
        document.querySelector('.coming-soon-page') !== null,
      )
    )
      reportVital(metric);
  });
  return null;
}
