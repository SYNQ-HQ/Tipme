'use client';
import { useEffect, useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { API_ORIGIN } from '@/lib/avatar-source';
import { downloadCanvas, useWebOrigin } from '@/lib/business/codes-api';
import {
  SIGN_STYLES,
  drawLocationSign,
  loadSignLogo,
  type SignLogo,
} from '@/lib/business-sign';
import { givingSignWords, type GivingCode } from '@/lib/giving/codes';
import { givingImageSource } from '@/lib/giving/image-source';
import { loadGivingCodes } from '@/lib/giving/setup-api';

/** The sign's style on screen and in a download: night (black), as today. */
export const NIGHT = SIGN_STYLES[0]!;

/** The organisation's public logo, loaded once for drawing: `undefined` while it loads. */
export function useGivingSignLogo(
  logoPath: string | null | undefined,
): SignLogo | null | undefined {
  const [loaded, setLoaded] = useState<{
    path: string | null | undefined;
    logo: SignLogo | null;
  } | null>(null);
  useEffect(() => {
    let current = true;
    // The public address, which serves only once verified (codes print only then): CORS lets the
    // canvas be downloaded (app.factory's cross-origin paths).
    void loadSignLogo(givingImageSource(logoPath, API_ORIGIN)).then((logo) => {
      if (current) setLoaded({ path: logoPath, logo });
    });
    return () => {
      current = false;
    };
  }, [logoPath]);
  return loaded && loaded.path === logoPath ? loaded.logo : undefined;
}

/**
 * Codes' reads and its download (spec §6.1, §6.4), shared by today's Codes section and the poster
 * Codes (the Giving board's G19), moved out of sections/codes.tsx unchanged: the codes only once
 * verified, kept with the organisation and attempt they were read for, the logo on the signs, Try
 * again, and a code's PNG. `codes` is undefined while it reads, null when the read failed.
 */
export function useGivingCodes(organisation: GivingOrganisationDetail) {
  const origin = useWebOrigin();
  const verified = organisation.status === 'verified';
  // Kept with the organisation and attempt it was read for, so a change never shows stale codes.
  const [loaded, setLoaded] = useState<{
    for: typeof organisation;
    attempt: number;
    codes: GivingCode[] | null;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!verified || !origin) return;
    let live = true;
    void loadGivingCodes(organisation, origin).then((codes) => {
      if (live) setLoaded({ for: organisation, attempt, codes });
    });
    return () => {
      live = false;
    };
  }, [organisation, verified, origin, attempt]);
  const logo = useGivingSignLogo(verified ? organisation.logoPath : null);

  const codes =
    loaded?.for === organisation && loaded.attempt === attempt
      ? loaded.codes
      : undefined;

  const download = async (code: GivingCode) => {
    const canvas = document.createElement('canvas');
    drawLocationSign(canvas, {
      ...givingSignWords(code, organisation),
      style: NIGHT,
      width: 1240,
      logo: await loadSignLogo(
        givingImageSource(organisation.logoPath, API_ORIGIN),
      ),
    });
    const name = code.path.replace(/^\/give\//, '').replace(/\//g, '-');
    void downloadCanvas(canvas, `tipme-give-${name}.png`);
  };

  return {
    origin,
    verified,
    codes,
    logo,
    retry: () => setAttempt((n) => n + 1),
    download,
  };
}
