'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, StateLine } from '@tipme/ui';
import { API_ORIGIN } from '@/lib/avatar-source';
import { downloadCanvas, useWebOrigin } from '@/lib/business/codes-api';
import {
  SIGN_STYLES,
  drawLocationSign,
  loadSignLogo,
  printedLink,
  type SignLogo,
} from '@/lib/business-sign';
import { givingSignWords, type GivingCode } from '@/lib/giving/codes';
import { givingImageSource } from '@/lib/giving/image-source';
import { loadGivingCodes } from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';
import { WaitsLine } from '../waits-on-verification';

const WORDS = GIVING_COPY.setup.codes;
const NIGHT = SIGN_STYLES[0]!;

export const givingPrintHref = (organisationId: string, path?: string) =>
  `/dashboard/giving/codes/print?${new URLSearchParams({
    org: organisationId,
    ...(path ? { code: path } : {}),
  })}`;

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

function SignPreview({
  code,
  organisation,
  logo,
}: {
  code: GivingCode;
  organisation: { slug: string; name: string };
  logo: SignLogo | null | undefined;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current && logo !== undefined)
      drawLocationSign(canvas.current, {
        ...givingSignWords(code, organisation),
        style: NIGHT,
        width: 480,
        logo,
      });
  }, [code, organisation, logo]);
  return (
    <canvas
      ref={canvas}
      className="business-codes__preview"
      role="img"
      aria-label={WORDS.signLabel(code.label, printedLink(code.url))}
    />
  );
}

/**
 * Codes (spec §6.1, §6.4): one per organisation, branch, category and branch × category, only for
 * what is in force. Nothing is drawn before TipMe has verified the organisation (as Business, M12),
 * so no code goes up that leads nowhere. A branch admin sees only their branch's.
 */
export function CodesSection({ organisation }: SectionProps) {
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

  if (organisation.status === 'suspended')
    return <p className="tm-hint">{WORDS.paused(organisation.name)}</p>;
  if (!verified)
    return (
      <WaitsLine organisation={organisation}>
        {WORDS.notVerified(organisation.name)}
      </WaitsLine>
    );
  const codes =
    loaded?.for === organisation && loaded.attempt === attempt
      ? loaded.codes
      : undefined;
  if (codes === undefined || !origin) return <Skeleton label={WORDS.loading} />;
  if (codes === null)
    return (
      <div className="business-codes">
        <StateLine tone="error">{WORDS.failed}</StateLine>
        <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
          {GIVING_COPY.setup.tryAgain}
        </Button>
      </div>
    );
  if (codes.length === 0) return <p>{WORDS.none}</p>;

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
  const [first] = codes;
  return (
    <div className="business-codes giving-codes">
      <p className="tm-hint">{WORDS.lead}</p>
      {first && (
        <div className="giving-codes__preview">
          <SignPreview code={first} organisation={organisation} logo={logo} />
        </div>
      )}
      <ul className="business-locations__list" role="list">
        {codes.map((code) => (
          <li
            key={code.path}
            className="business-location"
            data-testid="giving-code"
          >
            <span className="business-location__text">
              <strong>{code.label}</strong>
              <span className="tm-hint">{printedLink(code.url)}</span>
            </span>
            <div className="business-location__keys">
              <Button variant="secondary" onClick={() => void download(code)}>
                {WORDS.download(code.label)}
              </Button>
              <Link
                className="tm-button tm-button--secondary"
                href={givingPrintHref(organisation.id, code.path)}
              >
                {WORDS.print(code.label)}
              </Link>
            </div>
          </li>
        ))}
      </ul>
      <Link
        className="tm-button tm-button--secondary"
        href={givingPrintHref(organisation.id)}
      >
        {WORDS.printAll}
      </Link>
    </div>
  );
}
