import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterGivingRegister } from '@/components/dashboard-poster/giving/poster-giving-register';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { RegisterForm } from './register-form';

export const metadata: Metadata = { title: GIVING_COPY.setup.register.title };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell).
export const instant = false;

/**
 * Register an organisation: the poster form while the dashboard_poster switch is on, or for a person
 * on the preview list (the Giving board's G8 on the base scene), today's form otherwise. Both call
 * useGivingRegister(), so the email check, the fields, the register call and its refusals are the
 * same. The switch is read on the server for each request; a failed read is off.
 */
export default async function RegisterPage() {
  return (
    <Suspense>
      {(await getDashboardPosterOn()) ? (
        <PosterGivingRegister />
      ) : (
        <RegisterForm />
      )}
    </Suspense>
  );
}
