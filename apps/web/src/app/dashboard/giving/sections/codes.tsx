'use client';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, StateLine } from '@tipme/ui';
import {
  drawLocationSign,
  printedLink,
  type SignLogo,
} from '@/lib/business-sign';
import { givingSignWords, type GivingCode } from '@/lib/giving/codes';
import type { SectionProps } from '../giving-shell';
import { WaitsLine } from '../waits-on-verification';
import { NIGHT, useGivingCodes } from './use-giving-codes';

// Moved to use-giving-codes.ts (shared with the poster Codes); still read from here by Print.
export { useGivingSignLogo } from './use-giving-codes';

const WORDS = GIVING_COPY.setup.codes;

export const givingPrintHref = (organisationId: string, path?: string) =>
  `/dashboard/giving/codes/print?${new URLSearchParams({
    org: organisationId,
    ...(path ? { code: path } : {}),
  })}`;

/** The first code's sign, drawn as it prints (also the poster Codes' sign on paper). */
export function SignPreview({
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
  const { origin, verified, codes, logo, retry, download } =
    useGivingCodes(organisation);

  if (organisation.status === 'suspended')
    return <p className="tm-hint">{WORDS.paused(organisation.name)}</p>;
  if (!verified)
    return (
      <WaitsLine organisation={organisation}>
        {WORDS.notVerified(organisation.name)}
      </WaitsLine>
    );
  if (codes === undefined || !origin) return <Skeleton label={WORDS.loading} />;
  if (codes === null)
    return (
      <div className="business-codes">
        <StateLine tone="error">{WORDS.failed}</StateLine>
        <Button variant="secondary" onClick={retry}>
          {GIVING_COPY.setup.tryAgain}
        </Button>
      </div>
    );
  if (codes.length === 0) return <p>{WORDS.none}</p>;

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
