'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useGivingCodesPrint } from '@/app/dashboard/giving/codes/print/use-giving-codes-print';
import { givingPrintHref } from '@/app/dashboard/giving/sections/codes';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { printedLink, type SignLogo } from '@/lib/business-sign';
import type { GivingCode } from '@/lib/giving/codes';
import { posterCardFont } from '@/lib/poster-share-card';
import { codesTitle } from '@/lib/redesign-giving-lists';
import { SIGN_INKS, type SignInk } from '@/lib/redesign-sign';
import { drawCodeSign, NoCodes } from './giving-codes';
import { Bone, LoadFailedCard } from './parts';

const SHAPES = [
  { id: 'sign', name: 'Sign', size: 'A5' },
  { id: 'tent', name: 'Table card', size: 'A6' },
] as const;

/**
 * The redesigned Print your codes for an organisation (batch 10, approved 27 Dec 2026): one page for
 * each code, or `?code=` for one. Next keeps a page you left hidden in the document: draw nothing
 * behind another screen.
 */
export function RedesignGivingCodes() {
  return (usePathname() ?? '').replace(/\/$/, '') ===
    '/dashboard/giving/codes/print' ? (
    <Print />
  ) : null;
}

function Print() {
  const { answer, format, setFormat, logo, backHref, sheets, print, retry } =
    useGivingCodesPrint();
  const [ink, setInk] = useState<SignInk>(SIGN_INKS[0]);
  const [font, setFont] = useState('');
  useEffect(() => {
    void posterCardFont().then(setFont);
  }, []);
  const top = (
    <>
      <Link className="dr-back" href={backHref}>
        <NavIcon name="chev" />
        Codes
      </Link>
      <div className="dr-title">
        <h1>Print your codes</h1>
      </div>
    </>
  );
  if (!answer)
    return (
      <>
        {top}
        <div role="status" className="dr-panel dr-bones">
          <span className="sr-only">Loading your codes</span>
          <Bone height={44} />
          <Bone height={260} />
        </div>
      </>
    );
  if (
    answer === 'failed' ||
    (answer.organisation.status === 'verified' && !answer.codes)
  )
    return (
      <>
        {top}
        <LoadFailedCard onRetry={async () => retry()} />
      </>
    );
  const { organisation, codes } = answer;
  if (!codes)
    return (
      <>
        {top}
        <NoCodes organisation={organisation} />
      </>
    );
  const ready = font !== '' && logo !== undefined;
  return (
    <>
      {top}
      <div className="dr-codes">
        <section className="dr-panel" aria-label="What to print">
          <fieldset className="dr-choices">
            <legend>What to print</legend>
            {SHAPES.map((shape) => (
              <label key={shape.id}>
                <input
                  type="radio"
                  name="dr-codes-shape"
                  checked={format === shape.id}
                  onChange={() => setFormat(shape.id)}
                />
                <span>
                  {shape.name}
                  <small>{shape.size}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="dr-field" id="dr-codes-ink">
            Colour
          </p>
          <div className="dr-seg" role="group" aria-labelledby="dr-codes-ink">
            {SIGN_INKS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={ink.id === option.id}
                onClick={() => setInk(option)}
              >
                {option.name}
              </button>
            ))}
          </div>
          {sheets.length > 0 && (
            <button
              type="button"
              className="dr-btn dr-btn--purple dr-codes__go"
              disabled={!ready}
              onClick={print}
            >
              <NavIcon name="print" />
              Print {sheets.length} {sheets.length === 1 ? 'page' : 'pages'}
            </button>
          )}
          {codes.length > sheets.length && (
            <Link
              className="dr-btn dr-btn--quiet dr-purpose__all"
              href={givingPrintHref(organisation.id)}
            >
              Print all {codes.length} instead
            </Link>
          )}
        </section>
        {sheets.length === 0 ? (
          <section className="dr-card">
            <p className="dr-lead">
              {codes.length > 0 ? 'That code isn’t used now' : 'No codes now'}
            </p>
            <p className="dr-quiet">
              {codes.length > 0
                ? 'Its purpose or branch was hidden, removed or closed.'
                : 'Your branch isn’t open to people who give.'}
            </p>
          </section>
        ) : (
          <ul className="dr-codes__sheets" data-shape={format}>
            {sheets.map((code) => (
              <li key={code.path} data-shape={format}>
                <Drawn
                  code={code}
                  organisation={organisation}
                  ink={ink}
                  font={font}
                  logo={ready ? logo : undefined}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function Drawn({
  code,
  organisation,
  ink,
  font,
  logo,
}: {
  code: GivingCode;
  organisation: GivingOrganisationDetail;
  ink: SignInk;
  font: string;
  /** Undefined until the logo and the typeface are here: nothing is drawn before. */
  logo: SignLogo | null | undefined;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current && logo !== undefined)
      drawCodeSign(canvas.current, code, { organisation, ink, font, logo });
  }, [code, organisation, ink, font, logo]);
  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={`Sign for ${codesTitle(code)}: QR code for ${printedLink(code.url)}`}
    />
  );
}
