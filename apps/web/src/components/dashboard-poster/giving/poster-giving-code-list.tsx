'use client';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import {
  givingPrintHref,
  SignPreview,
} from '@/app/dashboard/giving/sections/codes';
import { useGivingCodes } from '@/app/dashboard/giving/sections/use-giving-codes';
import { printedLink } from '@/lib/business-sign';
import { verificationWait } from '@/lib/giving/get-ready';
import {
  codeListBlock,
  codeListSay,
  SIGN_TILT,
} from '@/lib/poster-giving-code-list';
import { NavIcon } from '../nav-icons';

// The poster Codes (the Giving board's G19, 15 Dec 2026), the body of its row under the Giving
// home's "Set up.", L1 on the base scene with the first sign on paper beside the list. Presentation
// only: the codes (only once verified, a branch admin's only their branch's), the signs, Try again,
// each PNG download and every print link are today's (useGivingCodes, SignPreview,
// givingPrintHref). Download and Print are icon buttons named with today's words. Styles: .dpgqr.

const WORDS = GIVING_COPY.setup.codes;

type Say = { before: string; em: string; after: string };

/** The say line (board .gsay, calm in a row): today's words, the board's words highlighted. */
function SayLine({ say }: { say: Say }) {
  return (
    <p className="dpgqr-say">
      {say.before}
      {say.em && <em>{say.em}</em>}
      {say.after}
    </p>
  );
}

/** The board's warning mark (GI.warn), beside a failed read. */
function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  );
}

export function PosterCodeList({ organisation }: SectionHandles) {
  const { origin, codes, logo, retry, download } = useGivingCodes(organisation);
  const block = codeListBlock({
    status: organisation.status,
    origin,
    codes,
  });
  const body = (children: ReactNode) => (
    <div className="dpgqr" data-testid="giving-poster-codes" data-state={block}>
      {children}
    </div>
  );

  if (block === 'paused')
    return body(
      <SayLine say={codeListSay('paused', WORDS.paused(organisation.name))} />,
    );
  if (block === 'notVerified') {
    // The owner of a pending organisation gets the way to where they stand (today's WaitsLine).
    const wait = verificationWait(organisation);
    return body(
      <>
        <SayLine
          say={codeListSay('notVerified', WORDS.notVerified(organisation.name))}
        />
        {wait && (
          <p className="dpgqr-p">
            <a className="dpgqr-link" href={wait.href}>
              {wait.label}
            </a>
          </p>
        )}
      </>,
    );
  }
  if (block === 'loading')
    return body(
      <div className="dpgqr-card">
        <Skeleton label={WORDS.loading} />
      </div>,
    );
  if (block === 'failed')
    return body(
      <div className="dpgqr-slip" role="alert">
        <span className="dpgqr-slip-ic" aria-hidden="true">
          <WarnIcon />
        </span>
        <div className="dpgqr-sliptxt">
          <b>{WORDS.failed}</b>
          <div className="dpgqr-btns">
            <button
              type="button"
              className="dp-pill dpgqr-pill-k dpgqr-sm"
              onClick={retry}
            >
              {GIVING_COPY.setup.tryAgain}
            </button>
          </div>
        </div>
      </div>,
    );
  if (block === 'empty' || !codes)
    return body(<p className="dpgqr-say">{WORDS.none}</p>);

  const [first] = codes;
  return body(
    <>
      <SayLine say={codeListSay('lead', WORDS.lead)} />
      <div className="dpgqr-btns">
        <Link
          className="dp-pill dpgqr-pill-p"
          href={givingPrintHref(organisation.id)}
        >
          <NavIcon name="print" />
          {WORDS.printAll}
        </Link>
      </div>
      <div className="dpgqr-grid">
        {first && (
          <div
            className="dpgqr-sign"
            style={{ '--r': `${SIGN_TILT}deg` } as CSSProperties}
          >
            <SignPreview code={first} organisation={organisation} logo={logo} />
          </div>
        )}
        <ul className="dpgqr-card dpgqr-list" role="list">
          {codes.map((code) => (
            <li key={code.path} className="dpgqr-row" data-testid="giving-code">
              <span className="dpgqr-txt">
                <b>{code.label}</b>
                <small>{printedLink(code.url)}</small>
              </span>
              <button
                type="button"
                className="dpgqr-icon"
                aria-label={WORDS.download(code.label)}
                onClick={() => void download(code)}
              >
                <NavIcon name="down" />
              </button>
              <Link
                className="dpgqr-icon"
                href={givingPrintHref(organisation.id, code.path)}
                aria-label={WORDS.print(code.label)}
              >
                <NavIcon name="print" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>,
  );
}
