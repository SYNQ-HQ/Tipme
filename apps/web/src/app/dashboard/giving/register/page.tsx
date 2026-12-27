import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterGivingRegister } from '@/components/dashboard-poster/giving/poster-giving-register';
import { RedesignGivingRegister } from '@/components/dashboard-redesign/giving-register';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { RegisterForm } from './register-form';

export const metadata: Metadata = { title: GIVING_COPY.setup.register.title };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell).
export const instant = false;

/**
 * With the dashboard_redesign switch on, the redesigned Add your organisation; else as before:
 * Register an organisation: the poster form while the dashboard_poster switch is on, or for a person
 * on the preview list (the Giving board's G8 on the base scene), today's form otherwise. All call
 * useGivingRegister(), so the email check, the fields, the register call and its refusals are the
 * same. The switch is read on the server for each request; a failed read is off.
 */
async function RegisterPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  const today = poster ? <PosterGivingRegister /> : <RegisterForm />;
  return (
    <Suspense>
      {redesign ? (
        <RedesignOr today={today}>
          <RedesignGivingRegister />
        </RedesignOr>
      ) : (
        today
      )}
    </Suspense>
  );
}

export default drawnPage(RegisterPage);
