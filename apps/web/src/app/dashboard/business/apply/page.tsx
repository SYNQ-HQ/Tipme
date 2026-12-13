import type { Metadata } from 'next';
import { PosterBusinessApply } from '@/components/dashboard-poster/business/poster-business-apply';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { ApplyForm } from './apply-form';

export const metadata: Metadata = { title: 'Create your business' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell).
export const instant = false;

/**
 * Create your business: the poster form with its live table card while the dashboard_poster switch
 * is on (the reference's #/business create form on ink), today's form otherwise. Both call
 * useApplyForm(), so the fields, rules and request are the same. A failed switch read is off.
 */
export default async function ApplyPage() {
  return (await getDashboardPosterOn()) ? (
    <PosterBusinessApply />
  ) : (
    <ApplyForm />
  );
}
