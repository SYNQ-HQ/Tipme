import type { JSX, ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { verificationWait } from '@/lib/giving/get-ready';

/**
 * A line that says something waits on TipMe's verification. The owner of a pending organisation
 * gets a link to where they stand; everyone else (HQ admins, a suspended organisation) reads the
 * words alone.
 */
export function WaitsLine({
  organisation,
  children,
}: {
  organisation: GivingOrganisationDetail;
  children: ReactNode;
}): JSX.Element {
  const wait = verificationWait(organisation);
  return (
    <p className="tm-hint" data-testid="giving-waits">
      {children}
      {wait && (
        <>
          {' '}
          <a href={wait.href}>{wait.label}</a>
        </>
      )}
    </p>
  );
}
