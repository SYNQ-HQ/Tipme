'use client';
import { GIVING_ORG_TYPES, type GivingOrgType } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import type {
  SectionHandles,
  SectionProps,
} from '@/app/dashboard/giving/giving-shell';
import {
  useGivingImage,
  useGivingProfile,
} from '@/app/dashboard/giving/sections/use-giving-profile';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { Field, ListBody, Status } from './poster-giving-list-parts';

// The poster Profile (the Giving board's G15, 15 Dec 2026), the body of its row under the Giving
// home's "Set up.", L1 calm form on the base scene: the logo and the cover on one card (today's
// picker, its type and size checks, the logo's positioning step and the cover's "Wide" and "On
// phones" frames), then the name, address, type, about and contact. Presentation only: the reads,
// the uploads, the save, who may rename and the rename lock once verified are today's
// (useGivingImage, useGivingProfile). Styles: .dpglist and .dpgprof.

const COPY = GIVING_COPY.setup;

/** The logo or the cover (board .g4 / .g8): today's hint, today's picker, unchanged. */
function ImageField({
  organisation,
  onChange,
  kind,
}: SectionProps & { kind: 'logo' | 'cover' }) {
  const { key, shown, busy, done, save } = useGivingImage({
    organisation,
    onChange,
    kind,
  });
  return (
    <div className={`dpgprof-media dpgprof-${kind}`}>
      <p className="dpglist-hint">
        {kind === 'logo' ? COPY.profile.logo : COPY.profile.cover}
      </p>
      <ImagePicker
        kind={kind}
        hasImage={Boolean(key)}
        tile={
          kind === 'logo' ? (
            <BusinessLogoTile
              name={organisation.name}
              src={shown}
              className="image-picker__logo"
            />
          ) : shown ? (
            // A private blob of the stored cover: the optimiser has no part in it.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt="" className="dpgprof-cover-image" />
          ) : (
            <span className="dpgprof-cover-blank" aria-hidden="true" />
          )
        }
        limits={
          kind === 'logo' ? COPY.profile.logoLimits : COPY.profile.coverLimits
        }
        onSave={save}
        status={done}
        disabled={busy}
        keepAlpha={kind === 'logo'}
      />
    </div>
  );
}

export function PosterProfile({ organisation, onChange }: SectionHandles) {
  const {
    id,
    pending,
    canRename,
    draft,
    setDraft,
    errors,
    line,
    busy,
    host,
    save,
  } = useGivingProfile({ organisation, onChange });

  const text = (
    key: 'name' | 'slug' | 'contactName' | 'contactEmail' | 'contactPhone',
    label: string,
    props: {
      maxLength: number;
      required?: boolean;
      type?: 'email' | 'tel';
      hint?: string;
      slug?: boolean;
    },
  ) => (
    <Field
      id={`${id}-${key}`}
      label={label}
      hint={props.hint}
      error={errors[key]}
    >
      {(control) => (
        <input
          {...control}
          type={props.type ?? 'text'}
          value={draft[key]}
          maxLength={props.maxLength}
          required={props.required}
          {...(props.slug ? { autoCapitalize: 'none', spellCheck: false } : {})}
          onChange={(event) =>
            setDraft((current) => ({ ...current, [key]: event.target.value }))
          }
        />
      )}
    </Field>
  );

  return (
    <ListBody screen="dpgprof" testId="giving-poster-profile">
      <div className="dpglist-card dpglist-pad dpgprof-images">
        <ImageField
          organisation={organisation}
          onChange={onChange}
          kind="logo"
        />
        <ImageField
          organisation={organisation}
          onChange={onChange}
          kind="cover"
        />
      </div>
      <form
        className="dpglist-card dpglist-pad"
        noValidate
        aria-label={COPY.sections.profile}
        onSubmit={(event) => void save(event)}
      >
        <div className="dpgt-form">
          {canRename ? (
            <>
              {text('name', COPY.register.name, {
                maxLength: 80,
                required: true,
              })}
              {text('slug', COPY.register.slug, {
                maxLength: 40,
                required: true,
                slug: true,
                hint: COPY.profile.slugHint(`${host}/give/${draft.slug}`),
              })}
              <Field id={`${id}-type`} label={COPY.register.type}>
                {(control) => (
                  <select
                    {...control}
                    value={draft.type}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        type: event.target.value as GivingOrgType,
                      }))
                    }
                  >
                    {GIVING_ORG_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {COPY.types[type]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </>
          ) : (
            // Locked (board G15.3, G15.4): the name and type as they stand, and why they can't change.
            <div className="dpgt-full dpgprof-locked">
              <dl className="dpgprof-kv">
                <div>
                  <dt>{COPY.register.name}</dt>
                  <dd data-testid="giving-name">{organisation.name}</dd>
                </div>
                <div>
                  <dt>{COPY.register.type}</dt>
                  <dd>{COPY.types[organisation.type]}</dd>
                </div>
              </dl>
              <p className="dpglist-hint" data-testid="giving-slug">
                {pending
                  ? COPY.profile.ownerOnly
                  : `${COPY.profile.lockedName} ${COPY.profile.lockedSlug(`${host}/give/${organisation.slug}`)}`}
              </p>
            </div>
          )}
          <Field
            id={`${id}-description`}
            label={COPY.register.description}
            hint={COPY.register.descriptionHint}
            error={errors['description']}
            full
          >
            {(control) => (
              <textarea
                {...control}
                className={`${control.className} dpgprof-ta`}
                value={draft.description}
                maxLength={500}
                rows={3}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
              />
            )}
          </Field>
          {text('contactName', COPY.register.contactName, {
            maxLength: 80,
            required: true,
          })}
          {text('contactEmail', COPY.register.contactEmail, {
            maxLength: 254,
            required: true,
            type: 'email',
          })}
          {text('contactPhone', COPY.register.contactPhone, {
            maxLength: 32,
            type: 'tel',
          })}
        </div>
        <div className="dpglist-send">
          <button
            type="submit"
            className="dp-pill dpglist-pill dpglist-ghost"
            disabled={busy}
          >
            {busy ? COPY.saving : COPY.profile.save}
          </button>
          <Status line={line} />
        </div>
      </form>
    </ListBody>
  );
}
