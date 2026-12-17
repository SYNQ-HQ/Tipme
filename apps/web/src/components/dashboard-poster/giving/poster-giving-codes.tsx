'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { CSSProperties, ReactNode } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import { FORMATS, Sheet } from '@/app/dashboard/giving/codes/print/sheet';
import { useGivingCodesPrint } from '@/app/dashboard/giving/codes/print/use-giving-codes-print';
import '@/components/giving/poster/giving-codes-print.css';
import { SIGN_STYLES } from '@/lib/business-sign';
import {
  codesBlock,
  codesSay,
  isGivingCodesPrintPath,
  signLean,
} from '@/lib/poster-giving-codes';
import { Chip } from '../chip';
import { NavIcon } from '../nav-icons';

// The poster Print your codes behind the dashboard_poster switch: the Giving board's G10 (15 Dec
// 2026), L2 on the lilac scene, like My QR. Presentation only: the organisation and its codes, the
// format and colour, `?code=` and printing are today's hook (useGivingCodesPrint), and the printed
// sheets are today's (Sheet: name, place line, QR, "Scan to give", link), unchanged on paper. Styles:
// the poster Giving sheets under .dpg.dpgc; on paper, giving-codes-print.css sets the frame aside.

const SETUP = GIVING_COPY.setup;
const WORDS = SETUP.codes;

/**
 * The poster Print your codes. Next keeps an earlier route mounted but hidden (cacheComponents), so
 * this renders nothing on any path but its own.
 */
export function PosterGivingCodes() {
  const path = usePathname();
  if (!isGivingCodesPrintPath(path)) return null;
  return <CodesPage />;
}

function Scene({
  children,
  busy = false,
}: {
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="dp dpg dpgc" aria-busy={busy || undefined}>
      {children}
    </div>
  );
}

/** The board's back arrow (reference I('back')). */
function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

/** A sentence said big, with the board's highlight. */
function Say({ parts }: { parts: ReturnType<typeof codesSay> }) {
  return (
    <p className="dp-say dpg-say dp-rl">
      {parts.before}
      {parts.em && <em>{parts.em}</em>}
      {parts.after}
    </p>
  );
}

/** The poster head (board .ghd): the chip, the title, then the state's sentence and actions. */
function Head({ children }: { children?: ReactNode }) {
  return (
    <section className="dpg-hd dpgc-hd print-hide" aria-labelledby="dpgc-hi">
      <Chip>{SETUP.sections.codes}</Chip>
      <h1 id="dpgc-hi" className="dp-hi dpg-hi dp-rl">
        {WORDS.printTitle}
      </h1>
      {children}
    </section>
  );
}

function CodesPage() {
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
    <Link className="dp-pill dpgc-ghost" href={backHref}>
      <BackIcon />
      {WORDS.back}
    </Link>
  );
  if (!answer || !origin)
    return (
      <Scene busy>
        <Head />
        <div className="dpg-card">
          <Skeleton label={WORDS.loading} />
        </div>
      </Scene>
    );
  const block = codesBlock(
    answer === 'failed'
      ? 'failed'
      : { status: answer.organisation.status, codes: answer.codes },
  );
  if (block || answer === 'failed') {
    const name = answer === 'failed' ? '' : answer.organisation.name;
    const sentence =
      block === 'paused'
        ? WORDS.paused(name)
        : block === 'notVerified'
          ? WORDS.notVerified(name)
          : WORDS.failed;
    return (
      <Scene>
        <Head>
          <div role={block === 'failed' ? 'alert' : undefined}>
            <Say parts={codesSay(block ?? 'failed', sentence, name)} />
          </div>
          <div className="dpgc-acts dp-rl">{back}</div>
        </Head>
      </Scene>
    );
  }

  const organisation = answer.organisation;
  return (
    <Scene>
      <Head>
        <Say
          parts={
            sheets.length === 0
              ? codesSay('none', WORDS.none, organisation.name)
              : codesSay(
                  'lead',
                  WORDS.printLead(organisation.name),
                  organisation.name,
                )
          }
        />
        <div className="dpgc-acts dp-rl">
          <button
            type="button"
            className="dp-pill dpg-pill-p dpgc-pill"
            onClick={print}
            disabled={sheets.length === 0}
          >
            <NavIcon name="print" />
            {WORDS.printButton}
          </button>
          {back}
        </div>
      </Head>
      {sheets.length > 0 && (
        <>
          <div className="dpg-card dpgc-opts print-hide dp-rv">
            <fieldset className="dpgc-fs">
              <legend>{WORDS.format}</legend>
              {FORMATS.map((option) => (
                <label key={option} className="dpgc-chk">
                  <input
                    type="radio"
                    name={`${id}-format`}
                    value={option}
                    checked={format === option}
                    onChange={() => setFormat(option)}
                  />
                  <span>
                    {WORDS.formats[option].name}
                    <small>{WORDS.formats[option].size}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <fieldset className="dpgc-fs">
              <legend>{WORDS.colour}</legend>
              {SIGN_STYLES.map((option) => (
                <label key={option.id} className="dpgc-chk">
                  <input
                    type="radio"
                    name={`${id}-style`}
                    value={option.id}
                    checked={styleId === option.id}
                    onChange={() => setStyleId(option.id)}
                  />
                  <span>
                    {option.id === 'night' ? WORDS.black : option.name}
                  </span>
                </label>
              ))}
            </fieldset>
          </div>
          <div className="business-print__sheets dpgc-sheets">
            {sheets.map((code, index) => (
              <Sheet
                key={code.path}
                code={code}
                organisation={organisation}
                format={format}
                style={style}
                logo={logo}
                className="dpgc-sheet"
                tilt={{ '--r': `${signLean(index)}deg` } as CSSProperties}
              />
            ))}
          </div>
        </>
      )}
    </Scene>
  );
}
