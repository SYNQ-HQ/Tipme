'use client';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Slip } from '@tipme/ui';
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_COPY.setup.verification;

/**
 * Where the organisation stands with TipMe, read only (ruling G-R38): how organisations will be
 * verified is the owner's open decision, so this says only the state, never how it happens or
 * when. Never "approved", "licensed" or "regulated".
 */
export function VerificationSection({ organisation }: SectionProps) {
  const { name, status } = organisation;
  if (status === 'suspended')
    return (
      <Slip tone="unsure" title={COPY.suspendedTitle} live="none">
        <p data-testid="giving-verification">{COPY.suspendedBody(name)}</p>
      </Slip>
    );
  return (
    <p className="business-standing" data-testid="giving-verification">
      <strong>
        {status === 'verified' ? COPY.verifiedTitle : COPY.pendingTitle}
      </strong>
      <span>
        {status === 'verified'
          ? COPY.verifiedBody(name)
          : COPY.pendingBody(name)}
      </span>
    </p>
  );
}
