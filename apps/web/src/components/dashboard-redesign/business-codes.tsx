'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { track } from '@/lib/analytics';
import {
  loadBusinessCodes,
  useSignLogo,
  useWebOrigin,
  type CodesAnswer,
} from '@/lib/business/codes-api';
import { codeUrl, printedLink, type SignLogo } from '@/lib/business-sign';
import { posterCardFont } from '@/lib/poster-share-card';
import { businessCodesQuery } from '@/lib/redesign-business';
import {
  drawBadge,
  drawFoldingCard,
  drawPlaceSign,
  drawStickers,
  printInks,
  printShapes,
  proPrint,
  stampExample,
  type PrintShape,
  type SignInk,
} from '@/lib/redesign-sign';
import { Bone, LoadFailedCard } from './parts';

type Sheet = { key: string; url: string; business: string; place: string } & (
  { kind: 'sign' | 'fold' | 'stick' } | { kind: 'badge'; name: string }
);

/**
 * The redesigned Print your codes (approved on the review board, 24 Dec 2026): one page for each
 * place, or for each person. The addresses it answers to are today's: ?business=, and ?location=,
 * ?member= or ?format= for fewer. Next keeps a page you left hidden in the document: draw nothing
 * behind another screen.
 */
export function RedesignBusinessCodes() {
  const query = useSearchParams();
  if (
    (usePathname() ?? '').replace(/\/$/, '') !==
    '/dashboard/business/codes/print'
  )
    return null;
  return <Codes key={query.toString()} {...businessCodesQuery(query)} />;
}

const none = (title: string, words: string) => (
  <section className="dr-card">
    <p className="dr-lead">{title}</p>
    <p className="dr-quiet">{words}</p>
  </section>
);

function Codes({
  businessId,
  onlyPlace,
  onlyMember,
  start,
}: ReturnType<typeof businessCodesQuery>) {
  const origin = useWebOrigin();
  const [answer, setAnswer] = useState<CodesAnswer | null>(null);
  const [shape, setShape] = useState<PrintShape>(start);
  const [inkId, setInk] = useState('black');
  const [font, setFont] = useState('');
  const read = () =>
    businessId
      ? loadBusinessCodes(businessId).then(setAnswer)
      : Promise.resolve();
  useEffect(() => {
    void read();
    void posterCardFont().then(setFont);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once: each address has its own key
  }, []);
  const extras =
    answer?.state === 'ready' ? answer.codes.business.extras : undefined;
  const inks = useMemo(() => printInks(extras), [extras]);
  const logo = useSignLogo(
    answer?.state === 'ready' ? answer.codes.business.logoPath : undefined,
  );
  const top = (
    <>
      <Link
        className="dr-back"
        href={`/dashboard/business${businessId ? `?${new URLSearchParams({ business: businessId })}` : ''}#places`}
      >
        <NavIcon name="chev" />
        Places and codes
      </Link>
      <div className="dr-title">
        <h1>Print your codes</h1>
      </div>
    </>
  );
  // No business in the address: nothing to load, so nothing to try again.
  if (!businessId)
    return (
      <>
        {top}
        {none(
          'Open your business first',
          'Its codes are under Places and codes, ready to print.',
        )}
      </>
    );
  if (!answer || !origin)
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
  if (answer.state === 'not-verified')
    return (
      <>
        {top}
        {none(
          'Not ready to print yet',
          'You can print once TipMe verifies your business.',
        )}
      </>
    );
  if (answer.state === 'failed')
    return (
      <>
        {top}
        <LoadFailedCard onRetry={read} />
      </>
    );

  const { business, location: places, staff } = answer.codes;
  const placeName = (id: string) =>
    places.find((place) => place.locationId === id)?.name ?? '';
  const sheets: Sheet[] =
    shape === 'badge'
      ? staff
          .filter(
            (person) =>
              (!onlyMember || person.memberId === onlyMember) &&
              (!onlyPlace || person.locationId === onlyPlace),
          )
          .map((person) => ({
            kind: 'badge',
            key: person.memberId,
            url: codeUrl(origin, person.path),
            business: business.name,
            place: placeName(person.locationId),
            name: person.shownName,
          }))
      : places
          .filter((place) => !onlyPlace || place.locationId === onlyPlace)
          .map((place) => ({
            kind: shape === 'fold' || shape === 'stick' ? shape : 'sign',
            key: place.locationId,
            url: codeUrl(origin, place.path),
            business: business.name,
            place: place.name,
          }));
  const ink = inks.find(({ id }) => id === inkId) ?? inks[0]!;
  const example = proPrint(extras, shape, ink.id);
  const ready = font !== '' && logo !== undefined;
  return (
    <>
      {top}
      <div className="dr-codes">
        <section className="dr-panel" aria-label="What to print">
          <fieldset className="dr-choices">
            <legend>What to print</legend>
            {printShapes(extras).map((option) => (
              <label key={option.id}>
                <input
                  type="radio"
                  name="dr-codes-shape"
                  checked={shape === option.id}
                  onChange={() => setShape(option.id)}
                />
                <span>
                  {option.name}
                  <small>{option.size}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="dr-field" id="dr-codes-ink">
            Colour
          </p>
          <div className="dr-seg" role="group" aria-labelledby="dr-codes-ink">
            {inks.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={ink.id === option.id}
                onClick={() => setInk(option.id)}
              >
                {option.name}
              </button>
            ))}
          </div>
          {ink.id === 'yours' && extras?.pro && !extras.colour && (
            <p className="dr-hint">
              Purple, until an owner picks a colour on the Customers’ page.
            </p>
          )}
          {example && (
            <>
              <p className="dr-soft dr-codes__pro">
                This one comes with Business Pro.
              </p>
              <Link
                className="dr-btn dr-btn--purple"
                href={`/dashboard/business?${new URLSearchParams({ business: businessId })}#plan`}
              >
                See Business Pro
              </Link>
            </>
          )}
          {sheets.length > 0 && !example && (
            <button
              type="button"
              className="dr-btn dr-btn--purple dr-codes__go"
              disabled={!ready}
              onClick={() => {
                track('qr_printed', { surface: 'qr' });
                window.print();
              }}
            >
              <NavIcon name="print" />
              Print {sheets.length} {sheets.length === 1 ? 'page' : 'pages'}
            </button>
          )}
        </section>
        {sheets.length === 0 ? (
          shape === 'badge' ? (
            none('Nobody has joined yet', 'Badges show here when staff accept.')
          ) : (
            none('You have no open place', 'Add one to print its code.')
          )
        ) : (
          <ul className="dr-codes__sheets" data-shape={shape}>
            {sheets.map((sheet) => (
              <li key={sheet.key} data-shape={shape}>
                <Drawn
                  sheet={sheet}
                  ink={ink}
                  example={example}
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

const WHAT = {
  sign: 'Sign',
  fold: 'Folding card',
  stick: 'Six stickers',
};

function Drawn({
  sheet,
  ink,
  example,
  font,
  logo,
}: {
  sheet: Sheet;
  ink: SignInk;
  example: boolean;
  font: string;
  /** Undefined until the logo and the typeface are here: nothing is drawn before. */
  logo: SignLogo | null | undefined;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { kind, url, business, place } = sheet;
  const name = kind === 'badge' ? sheet.name : '';
  useEffect(() => {
    if (!canvas.current || logo === undefined) return;
    if (kind === 'badge')
      drawBadge(canvas.current, {
        url,
        name,
        business,
        host: location.host,
        ink,
        font,
        width: 1020,
      });
    else if (kind === 'fold')
      drawFoldingCard(canvas.current, {
        url,
        place,
        link: printedLink(url),
        ink,
        font,
        // 200 dots an inch on A4.
        width: 1654,
      });
    else if (kind === 'stick')
      drawStickers(canvas.current, { url, ink, font, width: 1654 });
    else
      drawPlaceSign(canvas.current, {
        url,
        business,
        place,
        link: printedLink(url),
        logo,
        ink,
        font,
        // About 200 dots an inch on A5, more on A6.
        width: 1240,
      });
    if (example) stampExample(canvas.current, font);
  }, [kind, url, name, business, place, ink, example, font, logo]);
  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={
        kind === 'badge'
          ? `Badge for ${name} at ${business}, ${place}: QR code for ${printedLink(url)}`
          : `${WHAT[kind]} for ${business}, ${place}: QR code for ${printedLink(url)}`
      }
    />
  );
}
