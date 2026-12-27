'use client';
import Link from 'next/link';
import { useId, useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { givingPrintHref } from '@/app/dashboard/giving/sections/codes';
import { useGivingCodes } from '@/app/dashboard/giving/sections/use-giving-codes';
import { QrCode } from '@/components/dashboard-poster/business/qr-code';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { downloadCanvas } from '@/lib/business/codes-api';
import { printedLink, type SignLogo } from '@/lib/business-sign';
import type { GivingCode } from '@/lib/giving/codes';
import { posterCardFont } from '@/lib/poster-share-card';
import { codeGroups, codesTitle } from '@/lib/redesign-giving-lists';
import { drawGivingSign, SIGN_INKS, type SignInk } from '@/lib/redesign-sign';
import { ListWait, Picture } from './giving-list-parts';
import { Quiet, SetSheet } from './settings-parts';
import { copyLink } from './toast';

const { scanLine, orgLine } = GIVING_COPY.setup.codes;

/** One code's sign, on the screen, saved or printed. */
export const drawCodeSign = (
  canvas: HTMLCanvasElement,
  code: GivingCode,
  {
    organisation,
    ...look
  }: {
    organisation: Pick<GivingOrganisationDetail, 'name'>;
    logo: SignLogo | null;
    ink: SignInk;
    font: string;
  },
) =>
  drawGivingSign(canvas, {
    ...look,
    url: code.url,
    organisation: organisation.name,
    purpose: code.branch || code.purpose ? codesTitle(code) : orgLine,
    scan: scanLine,
    // About 200 dots an inch on A5, more on A6.
    width: 1240,
  });

/** Paused, or not verified yet: why there is no code. */
export function NoCodes({
  organisation: { id, name, status, role, verification },
}: {
  organisation: Pick<
    GivingOrganisationDetail,
    'id' | 'name' | 'status' | 'role' | 'verification'
  >;
}) {
  return status === 'suspended' ? (
    <section className="dr-card">
      <p className="dr-lead">No codes while you’re paused</p>
      <p className="dr-quiet">
        TipMe has paused {name}, so its codes can’t be printed for now.
      </p>
    </section>
  ) : (
    <section className="dr-card">
      <p className="dr-lead">Your codes come once TipMe verifies you</p>
      <p className="dr-quiet">So no code goes up before you can take gifts.</p>
      {role === 'owner' && (
        <div className="dr-acts">
          <Link
            className="dr-btn dr-btn--white dr-btn--small"
            href={`/dashboard/giving?${new URLSearchParams({ org: id })}#verification`}
          >
            {verification === 'submitted'
              ? 'See what you sent'
              : 'Send your details'}
          </Link>
        </div>
      )}
    </section>
  );
}

/**
 * Codes (batch 10, approved 27 Dec 2026): the whole organisation's first, or a branch's, then one
 * for each purpose. Only what givers can choose now has a code.
 */
export function GivingCodes({
  organisation,
  shown,
  say,
}: {
  organisation: GivingOrganisationDetail;
  shown: boolean;
  say: (words: string) => void;
}) {
  if (organisation.status !== 'verified')
    return <NoCodes organisation={organisation} />;
  // Read again each time it is opened: a purpose or branch may have changed in its own part.
  return shown ? <Codes organisation={organisation} say={say} /> : null;
}

function Codes({
  organisation,
  say,
}: {
  organisation: GivingOrganisationDetail;
  say: (words: string) => void;
}) {
  const id = useId();
  const { codes, logo, retry } = useGivingCodes(organisation);
  const [place, setPlace] = useState('');
  const [open, setOpen] = useState<GivingCode | null>(null);
  // One purpose's sheet covers the page's own line, so it has one.
  const [said, setSaid] = useState('');
  if (!codes)
    return (
      <ListWait
        failed={codes === null}
        label="Loading your codes"
        onRetry={retry}
      />
    );
  const groups = codeGroups(codes);
  const group = groups.find(({ main }) => main.path === place) ?? groups[0];
  if (!group)
    return (
      <section className="dr-card">
        <p className="dr-lead">No codes now</p>
        <p className="dr-quiet">Your branch isn’t open to people who give.</p>
      </section>
    );
  const { main, purposes } = group;
  const download = async (code: GivingCode, tell: typeof say) => {
    const canvas = document.createElement('canvas');
    drawCodeSign(canvas, code, {
      organisation,
      ink: SIGN_INKS[0],
      font: await posterCardFont(),
      logo: logo ?? null,
    });
    const name = code.path.replace(/^\/give\//, '').replace(/\//g, '-');
    tell(
      (await downloadCanvas(canvas, `tipme-give-${name}.png`))
        ? 'Code saved'
        : 'We couldn’t save it. Please try again.',
    );
  };
  return (
    <div className="dr-setcol">
      <div className="dr-biz__acts">
        <Link
          className="dr-btn dr-btn--white"
          href={givingPrintHref(organisation.id)}
        >
          <NavIcon name="print" />
          {groups.length > 1 ? `Print all ${codes.length}` : 'Print them all'}
        </Link>
      </div>
      {groups.length > 1 && (
        <div className="dr-purpose__where">
          <label className="dr-field" htmlFor={`${id}-place`}>
            Codes for
          </label>
          <select
            id={`${id}-place`}
            className="dr-input"
            value={main.path}
            onChange={(event) => setPlace(event.target.value)}
          >
            {groups.map(({ name, main: { path } }) => (
              <option key={path} value={path}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      <section className="dr-card dr-bizplace" aria-label={codesTitle(main)}>
        <div className="dr-bizplace__code">
          <span role="img" aria-label={`Code for ${codesTitle(main)}`}>
            <QrCode text={main.url} />
          </span>
        </div>
        <div className="dr-bizplace__words">
          <h2>{codesTitle(main)}</h2>
          <p className="dr-quiet">
            {main.branch
              ? 'People choose what to give to at this branch.'
              : 'People choose what to give to.'}
          </p>
          <p className="dr-bizplace__url">{printedLink(main.url)}</p>
          <div className="dr-acts">
            <button
              type="button"
              className="dr-btn dr-btn--white dr-btn--small"
              disabled={logo === undefined}
              onClick={() => void download(main, say)}
            >
              Download
              <span className="sr-only"> the code for {codesTitle(main)}</span>
            </button>
            <Link
              className="dr-btn dr-btn--small"
              href={givingPrintHref(organisation.id, main.path)}
            >
              Print
              <span className="sr-only"> the code for {codesTitle(main)}</span>
            </Link>
          </div>
        </div>
      </section>
      {purposes.length > 0 && (
        <section className="dr-panel dr-setlist" aria-label="For one purpose">
          <h2>For one purpose</h2>
          {purposes.map(({ name, icon, code }) => (
            <button
              key={code.path}
              type="button"
              className="dr-row dr-row--go"
              onClick={() => {
                setSaid('');
                setOpen(code);
              }}
            >
              {icon && <Picture icon={icon} />}
              <span className="dr-row__words">
                <b>{name}</b>
              </span>
              <NavIcon name="chev" />
            </button>
          ))}
        </section>
      )}
      <p className="dr-biz__cap">
        Renaming a purpose never breaks a printed code.
      </p>
      {open && (
        <SetSheet
          title={open.purpose ?? codesTitle(open)}
          onClose={() => setOpen(null)}
        >
          {open.branch && <p className="dr-soft">At {open.branch}</p>}
          <div className="dr-purpose__code">
            <span role="img" aria-label={`Code for ${codesTitle(open)}`}>
              <QrCode text={open.url} />
            </span>
            <p>{printedLink(open.url)}</p>
          </div>
          <button
            type="button"
            className="dr-btn dr-btn--black dr-btn--full"
            disabled={logo === undefined}
            onClick={() => void download(open, setSaid)}
          >
            Download
          </button>
          <div className="dr-pairbtns">
            <Link
              className="dr-btn dr-btn--quiet dr-btn--full"
              href={givingPrintHref(organisation.id, open.path)}
            >
              Print
            </Link>
            <Quiet
              onClick={() =>
                void copyLink(`${location.origin}${open.path}`, setSaid)
              }
            >
              Copy link
            </Quiet>
          </div>
          <p className="dr-fine" role="status">
            {said}
          </p>
        </SetSheet>
      )}
    </div>
  );
}
