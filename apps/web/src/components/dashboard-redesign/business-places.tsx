'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import type { BusinessDetail, BusinessLocationView } from '@tipme/contracts';
import { QrCode } from '@/components/dashboard-poster/business/qr-code';
import { codeUrl, printedLink } from '@/lib/business-sign';
import {
  downloadCanvas,
  signLogo,
  useWebOrigin,
} from '@/lib/business/codes-api';
import {
  addLocation,
  closeLocation,
  updateLocation,
} from '@/lib/business/setup-api';
import {
  setupFieldErrors,
  suggestSlug,
  type SetupField,
} from '@/lib/business/setup-form';
import { posterCardFont } from '@/lib/poster-share-card';
import { drawPlaceSign, SIGN_INKS } from '@/lib/redesign-sign';
import { printHref } from './business-notices';
import { AddressField, Ask, FAILED, PlanFull } from './business-parts';
import { useCodes } from './business-reads';
import { Bone } from './parts';
import { Field, Main, Problem, Quiet, SetSheet } from './settings-parts';
import { copyLink } from './toast';

type Open =
  | { kind: 'add' }
  | { kind: 'full' }
  | { kind: 'edit' | 'close'; place: BusinessLocationView };

/** Each place with its code: save it, share its page, see it, change it. */
export function BusinessPlaces({
  business,
  say,
  onChange,
}: {
  business: BusinessDetail;
  say: (words: string) => void;
  onChange: (next: BusinessDetail) => void;
}) {
  const owner = business.you.role === 'owner';
  const verified = business.status === 'verified';
  const { answer, retry } = useCodes(business);
  const origin = useWebOrigin();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const free = business.freeLimits?.applies ? business.freeLimits : null;
  const { usage } = business;
  const full = usage && usage.locations.used >= usage.locations.limit;
  const codes = answer?.state === 'ready' ? answer.codes : null;
  const failed = answer !== null && answer.state !== 'ready';
  const shown = business.locations.filter((place) => !place.closed);
  const closed = business.locations.filter((place) => place.closed);

  const download = async (place: BusinessLocationView, url: string) => {
    const canvas = document.createElement('canvas');
    drawPlaceSign(canvas, {
      url,
      business: business.name,
      place: place.name,
      link: printedLink(url),
      ink: SIGN_INKS[0],
      font: await posterCardFont(),
      width: 1240,
      logo: await signLogo(codes?.business.logoPath),
    });
    await downloadCanvas(canvas, `tipme-${business.slug}-${place.slug}.png`);
    say('Code saved');
  };
  const share = async (url: string) => {
    if (!navigator.share) return void copyLink(url, say);
    try {
      await navigator.share({ url });
    } catch {
      // Closed the share sheet.
    }
  };
  const saved = (next: BusinessDetail, words: string) => {
    onChange(next);
    close();
    say(words);
  };

  return (
    <div className="dr-setcol">
      {(owner || verified) && (
        <div className="dr-biz__acts">
          {owner && (
            <button
              type="button"
              className="dr-btn dr-btn--white"
              onClick={() => setOpen({ kind: full ? 'full' : 'add' })}
            >
              Add a place
            </button>
          )}
          {verified && (
            <Link
              className="dr-btn dr-biz__print"
              href={printHref(business.id)}
            >
              Print codes
            </Link>
          )}
        </div>
      )}
      {!verified && (
        <p className="dr-biz__cap">
          {business.status === 'pending'
            ? `Codes are ready to print once TipMe verifies ${business.name}.`
            : 'You can’t print codes while the business is paused.'}
        </p>
      )}
      {shown.map((place) => {
        const paused = free?.pausedLocationIds.includes(place.id) ?? false;
        const path = codes?.location.find(
          (entry) => entry.locationId === place.id,
        )?.path;
        const code = path && origin ? codeUrl(origin, path) : '';
        const page = `/b/${business.slug}/${place.slug}`;
        return (
          <section
            key={place.id}
            className="dr-card dr-bizplace"
            aria-label={place.name}
          >
            {verified && !paused && (
              <div className="dr-bizplace__code">
                {code ? (
                  <span role="img" aria-label={`QR code for ${place.name}`}>
                    <QrCode text={code} />
                  </span>
                ) : failed ? (
                  <p>Didn’t load</p>
                ) : (
                  <Bone height={112} />
                )}
              </div>
            )}
            <div className="dr-bizplace__words">
              <h2>{place.name}</h2>
              {paused && (
                <p>
                  Not taking tips. Free covers{' '}
                  {free!.locationLimit === 1
                    ? 'one place'
                    : `${free!.locationLimit} places`}
                  . Its printed code works again when you renew.
                </p>
              )}
              <p className="dr-quiet">{place.address}</p>
              <p className="dr-bizplace__url">
                {origin.replace(/^https?:\/\//, '')}
                {page}
              </p>
              <div className="dr-acts">
                {code && !paused && (
                  <button
                    type="button"
                    className="dr-btn dr-btn--white dr-btn--small"
                    onClick={() => void download(place, code)}
                  >
                    Download
                    <span className="sr-only"> the code for {place.name}</span>
                  </button>
                )}
                {failed && !paused && (
                  <button
                    type="button"
                    className="dr-btn dr-btn--white dr-btn--small"
                    onClick={retry}
                  >
                    Try again
                  </button>
                )}
                {verified && !paused && (
                  <>
                    <button
                      type="button"
                      className="dr-btn dr-btn--small"
                      onClick={() => void share(`${origin}${page}`)}
                    >
                      Share<span className="sr-only"> {place.name}</span>
                    </button>
                    <a
                      className="dr-btn dr-btn--small"
                      href={page}
                      target="_blank"
                      rel="noreferrer"
                    >
                      See it<span className="sr-only">: {place.name}</span>
                    </a>
                  </>
                )}
                <button
                  type="button"
                  className="dr-btn dr-btn--small"
                  onClick={() => setOpen({ kind: 'edit', place })}
                >
                  Edit<span className="sr-only"> {place.name}</span>
                </button>
              </div>
            </div>
          </section>
        );
      })}
      {closed.length > 0 && (
        <section className="dr-panel" aria-label="Closed places">
          <h2>Closed</h2>
          <ul className="dr-setlinks">
            {closed.map((place) => (
              <li key={place.id}>
                <span>
                  <b>{place.name}</b>
                  <small>{place.address}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {open?.kind === 'full' && (
        <PlanFull kind="place" business={business} onClose={close} />
      )}
      {(open?.kind === 'add' || open?.kind === 'edit') && (
        <PlaceSheet
          business={business}
          place={open.kind === 'edit' ? open.place : null}
          onClose={close}
          onFull={() => setOpen({ kind: 'full' })}
          onSaved={saved}
          onCloseIt={
            owner && open.kind === 'edit'
              ? () => setOpen({ kind: 'close', place: open.place })
              : undefined
          }
        />
      )}
      {open?.kind === 'close' && (
        <Ask
          title={`Close ${open.place.name}?`}
          words="Its page stops showing. The people there stay on your team."
          yes="Close it"
          no="Keep it open"
          onClose={close}
          run={async () => {
            const result = await closeLocation(business.id, open.place.id);
            if (!result.ok) return FAILED;
            saved(result.data, `${open.place.name} is closed`);
          }}
        />
      )}
    </div>
  );
}

function PlaceSheet({
  business,
  place,
  onClose,
  onFull,
  onSaved,
  onCloseIt,
}: {
  business: BusinessDetail;
  /** Null: a new one. */
  place: BusinessLocationView | null;
  onClose: () => void;
  onFull: () => void;
  onSaved: (next: BusinessDetail, words: string) => void;
  onCloseIt?: () => void;
}) {
  const [name, setName] = useState(place?.name ?? '');
  const [slug, setSlug] = useState(place?.slug ?? '');
  const [slugTyped, setSlugTyped] = useState(place !== null);
  const [address, setAddress] = useState(place?.address ?? '');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<SetupField, string>>>({});
  const [problem, setProblem] = useState('');
  const locked = place !== null && business.slugLocked;
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setProblem('');
    const result = place
      ? await updateLocation(business.id, place.id, {
          name,
          address,
          ...(locked ? {} : { slug }),
        })
      : await addLocation(business.id, { name, slug, address });
    setBusy(false);
    if (result.ok) return onSaved(result.data, place ? 'Saved' : 'Added');
    if (result.code === 'BUSINESS_LOCATION_LIMIT') return onFull();
    const told = setupFieldErrors(result, {
      locationAtTop: true,
      locationSlug: slug,
    });
    setErrors(told.fields);
    setProblem(told.form ?? '');
  };
  return (
    <SetSheet
      title={place ? `Edit ${place.name}` : 'Add a place'}
      busy={busy}
      onClose={onClose}
    >
      <form noValidate onSubmit={(event) => void save(event)}>
        <Field
          label="Name"
          value={name}
          maxLength={60}
          autoComplete="off"
          error={errors['location.name']}
          onChange={(event) => {
            setName(event.target.value);
            if (!slugTyped) setSlug(suggestSlug(event.target.value, 30));
          }}
        />
        <AddressField
          label="Address on TipMe"
          before={`…/${business.slug}/`}
          value={slug}
          maxLength={30}
          disabled={locked}
          hint={
            locked
              ? 'It can’t change, so printed codes keep working.'
              : undefined
          }
          error={errors['location.slug']}
          onChange={(event) => {
            setSlugTyped(true);
            setSlug(event.target.value.toLowerCase());
          }}
        />
        <Field
          label="Street address"
          value={address}
          maxLength={200}
          error={errors['location.address']}
          onChange={(event) => setAddress(event.target.value)}
        />
        <Problem text={problem} />
        <Main busy={busy}>{place ? 'Save' : 'Add it'}</Main>
      </form>
      {onCloseIt && (
        <Quiet disabled={busy} onClick={onCloseIt}>
          Close this place
        </Quiet>
      )}
    </SetSheet>
  );
}
