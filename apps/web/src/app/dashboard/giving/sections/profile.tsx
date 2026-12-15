'use client';
import { GIVING_ORG_TYPES, type GivingOrgType } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, InputField, StateLine, TextareaField } from '@tipme/ui';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { ImagePicker } from '@/components/image-picker/image-picker';
import type { SectionProps } from '../giving-shell';
import {
  useGivingImage,
  useGivingProfile,
  type ProfileDraft,
} from './use-giving-profile';

const COPY = GIVING_COPY.setup;

/**
 * The logo or the cover: the page photo's pipeline, previewed through the admin's own read. Its read
 * and save are useGivingImage(), shared with the poster Profile.
 */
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

/**
 * Profile (spec §6.2): the logo, cover, name, address, type, about line and contact. Owners and HQ
 * admins edit it; only the owner changes the name, address and type, and only until TipMe has
 * verified the organisation (they are what TipMe checks, and printed codes use the address). Its
 * state and save are useGivingProfile(), shared with the poster Profile.
 */
export function ProfileSection({ organisation, onChange }: SectionProps) {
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

  const input = (
    key: Exclude<keyof ProfileDraft, 'type' | 'description'>,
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
