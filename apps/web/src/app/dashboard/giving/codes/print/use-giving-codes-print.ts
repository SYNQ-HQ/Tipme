'use client';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { track } from '@/lib/analytics';
import { useWebOrigin } from '@/lib/business/codes-api';
import { SIGN_STYLES } from '@/lib/business-sign';
import type { GivingCode } from '@/lib/giving/codes';
import {
  loadGivingCodes,
  loadGivingOrganisation,
} from '@/lib/giving/setup-api';
import { useGivingSignLogo } from '../../sections/codes';
import type { Format } from './sheet';

/**
 * Print your codes' reads and choices (Task 10, as Business's), shared by today's print view and
 * the poster Print your codes (the Giving board's G10), moved out of print-view.tsx unchanged: the
 * organisation and its codes (only once verified), `?code=` for just one, the format and colour,
 * the logo on the signs, and printing.
 */
export function useGivingCodesPrint() {
  const params = useSearchParams();
  const organisationId = params.get('org') ?? '';
  const only = params.get('code');
  const id = useId();
  const origin = useWebOrigin();
  const [answer, setAnswer] = useState<
    | { organisation: GivingOrganisationDetail; codes: GivingCode[] | null }
    | 'failed'
    | null
  >(null);
  const [attempt, setAttempt] = useState(0);
  const [format, setFormat] = useState<Format>('sign');
  const [styleId, setStyleId] = useState(SIGN_STYLES[0]!.id);
  const style =
    SIGN_STYLES.find((entry) => entry.id === styleId) ?? SIGN_STYLES[0]!;

  useEffect(() => {
    if (!origin) return;
    void (async () => {
      const detail = organisationId
        ? await loadGivingOrganisation(organisationId)
        : null;
      if (!detail?.ok) return setAnswer('failed');
      setAnswer({
        organisation: detail.data,
        codes:
          detail.data.status === 'verified'
            ? await loadGivingCodes(detail.data, origin)
            : null,
      });
    })();
  }, [organisationId, origin, attempt]);
  const organisation =
    answer && answer !== 'failed' ? answer.organisation : null;
  const logo = useGivingSignLogo(
    organisation?.status === 'verified' ? organisation.logoPath : null,
  );
  const backHref = `/dashboard/giving?org=${encodeURIComponent(organisationId)}#codes`;
  const sheets =
    answer && answer !== 'failed' && answer.codes
      ? answer.codes.filter((code) => !only || code.path === only)
      : [];
  const print = () => {
    track('qr_printed', { surface: 'qr' });
    window.print();
  };

  return {
    id,
    origin,
    answer,
    format,
    setFormat,
    styleId,
    setStyleId,
    style,
    logo,
    backHref,
    retry: () => setAttempt((n) => n + 1),
    sheets,
    print,
  };
}
