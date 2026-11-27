'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, StateLine } from '@tipme/ui';
import { track } from '@/lib/analytics';
import { useWebOrigin } from '@/lib/business/codes-api';
import {
  SIGN_STYLES,
  drawLocationSign,
  printedLink,
  type SignLogo,
} from '@/lib/business-sign';
import { givingSignWords, type GivingCode } from '@/lib/giving/codes';
import {
  loadGivingCodes,
  loadGivingOrganisation,
} from '@/lib/giving/setup-api';
import type { QrStyle } from '@/lib/qr-render';
import { useGivingSignLogo } from '../../sections/codes';

const WORDS = GIVING_COPY.setup.codes;
const FORMATS = ['sign', 'tent'] as const;
type Format = (typeof FORMATS)[number];

function Sheet({
  code,
  organisation,
  format,
  style,
  logo,
}: {
  code: GivingCode;
  organisation: GivingOrganisationDetail;
  format: Format;
  style: QrStyle;
  logo: SignLogo | null | undefined;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current || logo === undefined) return;
    drawLocationSign(canvas.current, {
      ...givingSignWords(code, organisation),
      style,
      // About 200 dpi on A5, more on A6: crisp on paper.
      width: 1240,
      logo,
    });
  }, [code, organisation, style, logo]);
  const caption = `${organisation.name} · ${code.label}`;
  return (
    <figure
      className={`business-print__sheet business-print__sheet--${format}`}
    >
      <canvas
        ref={canvas}
        className="business-print__canvas"
        role="img"
        aria-label={WORDS.signLabel(caption, printedLink(code.url))}
      />
      <figcaption className="print-hide">{caption}</figcaption>
    </figure>
  );
}

/**
 * The print view for an organisation's giving codes (Task 10, as Business's): an A5 sign or an A6
 * table tent per code, one per printed page. `?code=` prints just one. Only a verified
 * organisation prints.
 */
export function GivingCodesPrintView() {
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
  }, [organisationId, origin]);
  const organisation =
    answer && answer !== 'failed' ? answer.organisation : null;
  const logo = useGivingSignLogo(
    organisation?.status === 'verified' ? organisation.logoPath : null,
  );

  const back = (
    <Link
      className="tm-button tm-button--secondary"
      href={`/dashboard/giving?org=${encodeURIComponent(organisationId)}#codes`}
    >
      {WORDS.back}
    </Link>
  );
  if (!answer || !origin)
    return (
      <div className="print-card business-print">
        <Skeleton label={WORDS.loading} />
      </div>
    );
  if (answer === 'failed' || !answer.codes)
    return (
      <div className="print-card business-print">
        <h1>{WORDS.printTitle}</h1>
        <StateLine tone="error">
          {answer !== 'failed' && answer.organisation.status !== 'verified'
            ? WORDS.notVerified(answer.organisation.name)
            : WORDS.failed}
        </StateLine>
        <div className="qr-actions">{back}</div>
      </div>
    );

  const sheets = answer.codes.filter((code) => !only || code.path === only);
  const print = () => {
    track('qr_printed', { surface: 'qr' });
    window.print();
  };
  return (
    <div className="print-card business-print">
      <h1 className="print-hide">{WORDS.printTitle}</h1>
      <p className="print-hide tm-hint">
        {WORDS.printLead(answer.organisation.name)}
      </p>
      <fieldset className="print-hide qr-formats">
        <legend>{WORDS.format}</legend>
        {FORMATS.map((option) => (
          <label key={option} className="qr-style">
            <input
              type="radio"
              name={`${id}-format`}
              value={option}
              checked={format === option}
              onChange={() => setFormat(option)}
            />
            <span>
              {WORDS.formats[option].name}
              <small className="qr-style__premium">
                {WORDS.formats[option].size}
              </small>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="print-hide qr-formats">
        <legend>{WORDS.colour}</legend>
        {SIGN_STYLES.map((option) => (
          <label key={option.id} className="qr-style">
            <input
              type="radio"
              name={`${id}-style`}
              value={option.id}
              checked={styleId === option.id}
              onChange={() => setStyleId(option.id)}
            />
            <span>{option.id === 'night' ? WORDS.black : option.name}</span>
          </label>
        ))}
      </fieldset>
      {sheets.length === 0 ? (
        <p>{WORDS.none}</p>
      ) : (
        <div className="business-print__sheets">
          {sheets.map((code) => (
            <Sheet
              key={code.path}
              code={code}
              organisation={answer.organisation}
              format={format}
              style={style}
              logo={logo}
            />
          ))}
        </div>
      )}
      <div className="print-hide qr-actions">
        <Button onClick={print} disabled={sheets.length === 0}>
          {WORDS.printButton}
        </Button>
        {back}
      </div>
    </div>
  );
}
