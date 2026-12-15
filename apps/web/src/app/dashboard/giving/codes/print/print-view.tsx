'use client';
import Link from 'next/link';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, StateLine } from '@tipme/ui';
import { SIGN_STYLES } from '@/lib/business-sign';
import { FORMATS, Sheet } from './sheet';
import { useGivingCodesPrint } from './use-giving-codes-print';

const WORDS = GIVING_COPY.setup.codes;

/**
 * The print view for an organisation's giving codes (Task 10, as Business's): an A5 sign or an A6
 * table tent per code, one per printed page. `?code=` prints just one. Only a verified
 * organisation prints. Its reads and choices are useGivingCodesPrint(), and its sheets Sheet,
 * shared with the poster Print your codes.
 */
export function GivingCodesPrintView() {
  const {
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
    sheets,
    print,
  } = useGivingCodesPrint();

  const back = (
    <Link className="tm-button tm-button--secondary" href={backHref}>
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
