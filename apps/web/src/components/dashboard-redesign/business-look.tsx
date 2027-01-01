'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  BUSINESS_COLOURS,
  WELCOME_LIMIT,
  businessColourHex,
  businessLookSchema,
  type BusinessColour,
  type BusinessDetail,
  type BusinessLook,
} from '@tipme/contracts';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { PlaceBand } from '@/components/business/place/place-band';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { usePrivateLogo } from '@/lib/business/logo';
import {
  lookPath,
  placePath,
  removePicture,
  saveLook,
  savePlaceHours,
  sendPicture,
  type LookRead,
} from '@/lib/business/look-api';
import { pickerFailure, type PickerOutcome } from '@/lib/photo-errors';
import {
  CLOSED_WEEK,
  addedHours,
  dayRows,
  lookProblem,
  lookState,
  placeNow,
  setRow,
  splitsDays,
  timesMissing,
  welcomeCount,
} from '@/lib/redesign-look';
import { Bone, LoadFailedCard } from './parts';
import { Main, Problem, SetRow, SetSheet } from './settings-parts';

type Place = BusinessLook['places'][number];
type Shown = { colour: BusinessColour; welcome: string; cover: string | null };

const EXAMPLE: Shown = {
  colour: 'leaf',
  welcome: 'Welcome. Thank the person who served you.',
  cover: null,
};

/**
 * Business Pro's customers' page (approved on the review board, batch 49, 1 Jan 2027; ADR-0029): the
 * cover, colour and welcome on the page a printed code opens, and each place's photo and hours.
 * Owners only.
 */
export function BusinessLookPart({
  business,
  read,
  logo,
  staff,
  renew,
  say,
}: {
  business: BusinessDetail;
  read: LookRead;
  logo: string | null;
  /** Names on the team, for the preview. */
  staff: string[];
  /** The button that brings Business Pro back. */
  renew: ReactNode;
  say: (words: string) => void;
}) {
  const { look } = read;
  const cover = usePrivateLogo(
    lookPath(business.id, '/cover'),
    look?.coverPath,
  );
  if (look === undefined)
    return (
      <section className="dr-panel">
        <div role="status" className="dr-bones">
          <span className="sr-only">Loading your customers’ page</span>
          <Bone height={130} />
          <Bone height={44} width="70%" />
          <Bone height={80} />
        </div>
      </section>
    );
  if (look === null)
    return <LoadFailedCard onRetry={async () => read.retry()} />;
  const place = look.places[0]?.name;
  const preview = (shown: Shown) => (
    <Preview
      shown={shown}
      business={business.name}
      where={place ? `${business.name}, ${place}` : business.name}
      logo={logo}
      staff={staff}
    />
  );
  const state = lookState(business.plan, look);
  if (state === 'locked')
    return (
      <div className="dr-setcol">
        <section className="dr-card">
          <p className="dr-lead">Make this page look like your place</p>
          <p className="dr-quiet">
            Your own cover, colour and welcome on the page customers see.
          </p>
          <div className="dr-acts">
            <a className="dr-btn dr-btn--white dr-btn--small" href="#plan">
              See Business Pro
            </a>
          </div>
        </section>
        {preview(EXAMPLE)}
      </div>
    );
  if (state === 'ended')
    return (
      <div className="dr-setcol">
        <section className="dr-panel dr-biz__slip" role="status">
          <p>
            <b>Customers see the plain page for now.</b> Your cover, colour and
            welcome are saved and come back with Business Pro.
          </p>
          <div className="dr-acts">{renew}</div>
        </section>
        {preview({
          colour: look.colour ?? 'purple',
          welcome: look.welcome ?? '',
          cover,
        })}
      </div>
    );
  return (
    <Editor
      business={business}
      look={look}
      cover={cover}
      take={read.take}
      say={say}
      preview={preview}
    />
  );
}

/** The top of the page a customer opens, as it would look now. */
function Preview({
  shown,
  business,
  where,
  logo,
  staff,
}: {
  shown: Shown;
  business: string;
  where: string;
  logo: string | null;
  staff: string[];
}) {
  return (
    <div className="dr-seen" aria-hidden="true" data-testid="look-preview">
      <PlaceBand colour={shown.colour} src={shown.cover} />
      <div>
        <BusinessLogoTile
          name={business}
          src={logo}
          className="dr-seen__mark"
        />
        <b>Who served you?</b>
        <small>{where}</small>
        {shown.welcome && <p>{shown.welcome}</p>}
        {staff.slice(0, 2).map((name, i) => (
          <span key={i} className="dr-seen__row">
            <i style={{ background: businessColourHex(shown.colour) }}>
              {Array.from(name)[0]?.toUpperCase()}
            </i>
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}

function Editor({
  business,
  look,
  cover,
  take,
  say,
  preview,
}: {
  business: BusinessDetail;
  look: BusinessLook;
  cover: string | null;
  take: (next: BusinessLook) => void;
  say: (words: string) => void;
  preview: (shown: Shown) => ReactNode;
}) {
  const id = useId();
  const [colour, setColour] = useState<BusinessColour>(look.colour ?? 'purple');
  const [welcome, setWelcome] = useState(look.welcome ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ welcome?: string; form?: string }>(
    {},
  );
  const [open, setOpen] = useState<string | null>(null);
  const opened = look.places.find((place) => place.locationId === open);
  const saved =
    business.status === 'verified' ? 'Saved. Customers see it now' : 'Saved';

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!businessLookSchema.safeParse({ colour, welcome }).success)
      return setProblem({ welcome: lookProblem('VALIDATION_FAILED') });
    setProblem({});
    setBusy(true);
    const result = await saveLook(business.id, { colour, welcome });
    setBusy(false);
    if (!result.ok) return setProblem({ form: lookProblem(result.code) });
    take(result.data);
    setWelcome(result.data.welcome ?? '');
    say(saved);
  };

  return (
    <div className="dr-setcol">
      <div className="dr-look2">
        <form
          className="dr-panel"
          noValidate
          onSubmit={(event) => void save(event)}
        >
          <BandPicker
            kind="cover"
            path={lookPath(business.id, '/cover')}
            has={look.coverPath !== null}
            colour={colour}
            src={cover}
            take={take}
            onSaved={() => say(saved)}
            onRemoved={() => say('Cover removed')}
          />
          <fieldset className="dr-swatches">
            <legend className="dr-field">Colour</legend>
            <div>
              {BUSINESS_COLOURS.map(({ id: value, name, hex }) => (
                <label key={value} title={name}>
                  <input
                    type="radio"
                    name={`${id}-colour`}
                    value={value}
                    checked={colour === value}
                    onChange={() => setColour(value)}
                  />
                  <i style={{ background: hex }} aria-hidden="true" />
                  <span className="sr-only">{name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="dr-field" htmlFor={`${id}-welcome`}>
            Welcome
          </label>
          <textarea
            id={`${id}-welcome`}
            className="dr-input dr-input--long dr-look2__welcome"
            rows={2}
            value={welcome}
            aria-invalid={problem.welcome ? true : undefined}
            aria-describedby={`${id}-count ${id}-problem`}
            onChange={(event) => {
              setWelcome(
                Array.from(event.target.value).slice(0, WELCOME_LIMIT).join(''),
              );
              setProblem({});
            }}
          />
          <p id={`${id}-count`} className="dr-hint">
            {welcomeCount(welcome)}
          </p>
          <Problem id={`${id}-problem`} text={problem.welcome} />
          <Problem text={problem.form} />
          <button
            type="submit"
            className="dr-btn dr-btn--purple"
            aria-busy={busy}
          >
            Save
          </button>
        </form>
        {preview({ colour, welcome: welcome.trim(), cover })}
      </div>
      {look.places.length > 0 && (
        <section className="dr-panel dr-setlist">
          <h2>Photo and hours</h2>
          {look.places.map((place) => (
            <SetRow
              key={place.locationId}
              title={place.name}
              now={placeNow(place)}
              onClick={() => setOpen(place.locationId)}
            />
          ))}
        </section>
      )}
      {opened && (
        <PlaceSheet
          business={business.id}
          place={opened}
          colour={colour}
          take={take}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            say('Saved');
          }}
        />
      )}
    </div>
  );
}

/** The cover, or a place's photo, with its buttons on it. It is sent as soon as it is positioned. */
function BandPicker({
  kind,
  path,
  has,
  colour,
  src,
  take,
  onSaved,
  onRemoved,
  status,
}: {
  kind: 'cover' | 'photo';
  path: string;
  has: boolean;
  colour: BusinessColour;
  src: string | null;
  take: (next: BusinessLook) => void;
  onSaved?: () => void;
  onRemoved?: () => void;
  status?: string;
}) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const save = async (picture: Blob): Promise<PickerOutcome> => {
    setError('');
    const result = await sendPicture(path, picture);
    if (!result.ok)
      return result.code === 'BUSINESS_PRO_REQUIRED'
        ? { ok: false, message: lookProblem(result.code) }
        : pickerFailure(result.code);
    take(result.data);
    onSaved?.();
    return { ok: true };
  };
  const remove = async () => {
    setRemoving(true);
    setError('');
    const result = await removePicture(path);
    setRemoving(false);
    if (!result.ok) return setError(lookProblem(result.code));
    take(result.data);
    onRemoved?.();
  };
  return (
    <div className="dr-stu__picker dr-bandpick" data-photo="">
      <ImagePicker
        kind={kind}
        band
        hasImage={has}
        chooseLabel={kind === 'cover' ? 'Add a cover' : 'Add a photo'}
        tile={<PlaceBand colour={colour} src={has ? src : null} />}
        limits="JPEG, PNG or WebP, up to 5 MB"
        onSave={save}
        remove={{ label: 'Remove', onRemove: () => void remove() }}
        status={status}
        error={error}
        disabled={removing}
      />
    </div>
  );
}

function PlaceSheet({
  business,
  place,
  colour,
  take,
  onClose,
  onSaved,
}: {
  business: string;
  place: Place;
  colour: BusinessColour;
  take: (next: BusinessLook) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const path = placePath(business, place.locationId, 'photo');
  const photo = usePrivateLogo(path, place.photoPath);
  const [week, setWeek] = useState(place.hours ?? CLOSED_WEEK);
  const [each, setEach] = useState(() => splitsDays(place.hours));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [status, setStatus] = useState('');
  const days = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  // The button that asked for seven rows is gone: on to the first of them.
  useEffect(() => {
    if (first.current) first.current = false;
    else days.current?.querySelector<HTMLElement>('input, button')?.focus();
  }, [each]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (timesMissing(week))
      return setProblem('Set both times, or mark the day closed.');
    setProblem('');
    setBusy(true);
    const result = await savePlaceHours(
      business,
      place.locationId,
      week.some((day) => day !== null) ? week : null,
    );
    setBusy(false);
    if (!result.ok) return setProblem(lookProblem(result.code));
    take(result.data);
    onSaved();
  };

  return (
    <SetSheet title={place.name} busy={busy} onClose={onClose}>
      <BandPicker
        kind="photo"
        path={path}
        has={place.photoPath !== null}
        colour={colour}
        src={photo}
        take={take}
        onSaved={() => setStatus('Photo saved.')}
        onRemoved={() => setStatus('Photo removed.')}
        status={status}
      />
      <form noValidate onSubmit={(event) => void save(event)}>
        <div ref={days}>
          {dayRows(week, each).map((row) => {
            const { name, hours } = row;
            const change = (next: typeof hours) => {
              setProblem('');
              setWeek(setRow(week, row, next));
            };
            return (
              <div
                key={name}
                className="dr-hours"
                role="group"
                aria-label={name}
              >
                <b>{name}</b>
                <button
                  type="button"
                  className="dr-btn dr-btn--quiet dr-btn--small"
                  onClick={() => change(hours ? null : addedHours(week))}
                >
                  {hours ? 'Mark closed' : 'Add hours'}
                </button>
                {hours ? (
                  <span>
                    <input
                      type="time"
                      aria-label={`${name}, opens`}
                      value={hours.open}
                      onChange={(event) =>
                        change({ ...hours, open: event.target.value })
                      }
                    />
                    to
                    <input
                      type="time"
                      aria-label={`${name}, closes`}
                      value={hours.close}
                      onChange={(event) =>
                        change({ ...hours, close: event.target.value })
                      }
                    />
                  </span>
                ) : (
                  <span className="dr-hours__shut">Closed</span>
                )}
              </div>
            );
          })}
        </div>
        {!each && (
          <button
            type="button"
            className="dr-btn dr-btn--quiet dr-btn--small"
            onClick={() => setEach(true)}
          >
            Set each day
          </button>
        )}
        <Problem text={problem} />
        <Main busy={busy}>Save</Main>
      </form>
    </SetSheet>
  );
}
