'use client';
import { useId, useState, type FormEvent } from 'react';
import {
  GIVING_ORG_TYPES,
  type GivingOrganisationDetail,
  type GivingOrgType,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, InputField, StateLine, TextareaField } from '@tipme/ui';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import {
  ImagePicker,
  pickerFailure,
  type PickerOutcome,
} from '@/components/image-picker/image-picker';
import { usePrivateLogo } from '@/lib/business/logo';
import { PHOTO_LIMIT_BYTES, photoErrors } from '@/lib/photo-errors';
import { shrinkPhoto } from '@/lib/shrink-photo';
import {
  givingImagePreviewPath,
  refusalOf,
  updateGivingOrganisation,
  uploadGivingImage,
} from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_COPY.setup;

/** The logo or the cover: the page photo's pipeline, previewed through the admin's own read. */
function ImageField({
  organisation,
  onChange,
  kind,
}: SectionProps & { kind: 'logo' | 'cover' }) {
  const path = givingImagePreviewPath(organisation.id, kind);
  const key = kind === 'logo' ? organisation.logoPath : organisation.coverPath;
  const shown = usePrivateLogo(path, key);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const save = async (picture: Blob): Promise<PickerOutcome> => {
    setBusy(true);
    setDone('');
    // A logo that already fits keeps its transparency; anything else is shrunk first.
    const keepsAlpha =
      kind === 'logo' &&
      (picture.type === 'image/png' || picture.type === 'image/webp') &&
      picture.size <= PHOTO_LIMIT_BYTES;
    const file = keepsAlpha ? picture : await shrinkPhoto(picture);
    if (file.size > PHOTO_LIMIT_BYTES) {
      setBusy(false);
      return { ok: false, message: photoErrors['PAYLOAD_TOO_LARGE']! };
    }
    const result = await uploadGivingImage(organisation.id, kind, file);
    setBusy(false);
    if (!result.ok) return pickerFailure(result.code);
    onChange(result.data);
    setDone(kind === 'logo' ? COPY.profile.logoSaved : COPY.profile.coverSaved);
    return { ok: true };
  };
  return (
    <div className={`business-details__logo giving-profile__${kind}`}>
      <p className="tm-hint">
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
            <img src={shown} alt="" className="giving-profile__cover-image" />
          ) : (
            <span className="giving-profile__cover-blank" aria-hidden="true" />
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

const draftOf = (organisation: GivingOrganisationDetail) => ({
  name: organisation.name,
  slug: organisation.slug,
  type: organisation.type,
  description: organisation.description ?? '',
  contactName: organisation.contact?.name ?? '',
  contactEmail: organisation.contact?.email ?? '',
  contactPhone: organisation.contact?.phone ?? '',
});
type Draft = ReturnType<typeof draftOf>;

/**
 * Profile (spec §6.2): the logo, cover, name, address, type, about line and contact. Owners and HQ
 * admins edit it; only the owner changes the name, address and type, and only until TipMe has
 * verified the organisation (they are what TipMe checks, and printed codes use the address).
 */
export function ProfileSection({ organisation, onChange }: SectionProps) {
  const id = useId();
  const owner = organisation.role === 'owner';
  const pending = organisation.status === 'pending';
  const canRename = owner && pending;
  const [draft, setDraft] = useState(() => draftOf(organisation));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<{ tone: 'error' | 'status'; text: string }>({
    tone: 'status',
    text: '',
  });
  const [busy, setBusy] = useState(false);
  // A newer organisation from the page (a save here or elsewhere) resets the fields to it.
  const [shown, setShown] = useState(organisation);
  if (shown !== organisation) {
    setShown(organisation);
    setDraft(draftOf(organisation));
  }
  const host = typeof window === 'undefined' ? '' : window.location.host;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setLine({ tone: 'status', text: '' });
    const phone = draft.contactPhone.trim();
    const about = draft.description.trim();
    const result = await updateGivingOrganisation(organisation.id, {
      // Sent only while they can change: a locked field is never touched.
      ...(canRename
        ? { name: draft.name, slug: draft.slug, type: draft.type }
        : {}),
      description: about ? about : null,
      contactName: draft.contactName,
      contactEmail: draft.contactEmail,
      contactPhone: phone ? phone : null,
    });
    setBusy(false);
    if (result.ok) {
      onChange(result.data);
      setLine({ tone: 'status', text: COPY.saved });
      return;
    }
    const told = refusalOf(result, COPY.fields);
    setErrors(told.fields);
    if (told.form) setLine({ tone: 'error', text: told.form });
  };

  const input = (
    key: Exclude<keyof Draft, 'type' | 'description'>,
    label: string,
    props: Partial<Parameters<typeof InputField>[0]> = {},
  ) => (
    <InputField
      id={`${id}-${key}`}
      label={label}
      value={draft[key]}
      error={errors[key]}
      onChange={(event) =>
        setDraft((current) => ({ ...current, [key]: event.target.value }))
      }
      {...props}
    />
  );

  return (
    <div className="business-details giving-profile">
      <ImageField organisation={organisation} onChange={onChange} kind="logo" />
      <ImageField
        organisation={organisation}
        onChange={onChange}
        kind="cover"
      />
      <form
        className="business-details__form"
        noValidate
        onSubmit={(event) => void save(event)}
      >
        {canRename ? (
          <>
            {input('name', COPY.register.name, {
              maxLength: 80,
              required: true,
            })}
            {input('slug', COPY.register.slug, {
              maxLength: 40,
              required: true,
              autoCapitalize: 'none',
              spellCheck: false,
              hint: COPY.profile.slugHint(`${host}/give/${draft.slug}`),
            })}
            <div className="tm-field">
              <label htmlFor={`${id}-type`}>{COPY.register.type}</label>
              <select
                id={`${id}-type`}
                className="tm-input"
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
            </div>
          </>
        ) : (
          <div className="business-details__locked">
            <p>
              <span className="tm-hint">{COPY.register.name}</span>{' '}
              <strong data-testid="giving-name">{organisation.name}</strong>
            </p>
            <p>
              <span className="tm-hint">{COPY.register.type}</span>{' '}
              <strong>{COPY.types[organisation.type]}</strong>
            </p>
            <p className="tm-hint" data-testid="giving-slug">
              {pending
                ? COPY.profile.ownerOnly
                : `${COPY.profile.lockedName} ${COPY.profile.lockedSlug(`${host}/give/${organisation.slug}`)}`}
            </p>
          </div>
        )}
        <TextareaField
          id={`${id}-description`}
          label={COPY.register.description}
          hint={COPY.register.descriptionHint}
          value={draft.description}
          maxLength={500}
          error={errors['description']}
          onChange={(event) =>
            setDraft((current) => ({
              ...current,
              description: event.target.value,
            }))
          }
        />
        {input('contactName', COPY.register.contactName, {
          maxLength: 80,
          required: true,
        })}
        {input('contactEmail', COPY.register.contactEmail, {
          type: 'email',
          maxLength: 254,
          required: true,
        })}
        {input('contactPhone', COPY.register.contactPhone, {
          type: 'tel',
          maxLength: 32,
        })}
        <div className="business-details__send">
          <Button type="submit" variant="secondary" disabled={busy}>
            {busy ? COPY.saving : COPY.profile.save}
          </Button>
          <StateLine tone={line.tone}>{line.text}</StateLine>
        </div>
      </form>
    </div>
  );
}
