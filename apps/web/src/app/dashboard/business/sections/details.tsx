'use client';
import Link from 'next/link';
import { useId } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { Button, InputField, Slip, StateLine } from '@tipme/ui';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { ImagePicker } from '@/components/image-picker/image-picker';
import {
  useBusinessLogo,
  useDetailsForm,
  type DetailsDraft,
} from './use-details';

/** Where the business stands with TipMe. Never "approved", "licensed" or "regulated" (M10). */
function Standing({ business }: { business: BusinessDetail }) {
  if (business.status === 'verified')
    return (
      <p className="business-standing" data-testid="business-standing">
        <strong>Verified business</strong>
        <span>
          TipMe checked this business’s name, address and contact when it
          joined.
        </span>
      </p>
    );
  if (business.status === 'suspended')
    return (
      <Slip tone="unsure" title="Paused by TipMe" live="none">
        {/* The reason staff wrote, shown as text only. */}
        <p data-testid="business-standing">
          Paused by TipMe: {business.suspendedReason ?? 'No reason given.'}
        </p>
      </Slip>
    );
  return (
    <p className="business-standing" data-testid="business-standing">
      <strong>Waiting to be verified</strong>
      <span>
        TipMe staff will check its name, address and contact. Your codes go live
        once it’s verified.
      </span>
    </p>
  );
}

/**
 * Owners: the square logo the public pages show beside the name (the initial without one). The
 * page photo's pipeline: the same limits, and TipMe re-encodes it without hidden details.
 */
function LogoField({
  business,
  onChange,
}: {
  business: BusinessDetail;
  onChange?: (next: BusinessDetail) => void;
}) {
  const { logo, busy, error, done, save, removeLogo } = useBusinessLogo(
    business,
    onChange,
  );
  return (
    <div className="business-details__logo">
      <p className="tm-hint">
        Logo (optional). It shows beside your name on your location and staff
        pages.
      </p>
      <ImagePicker
        kind="logo"
        hasImage={Boolean(business.logoPath)}
        tile={
          <BusinessLogoTile
            name={business.name}
            src={logo}
            className="image-picker__logo"
          />
        }
        limits="JPEG, PNG or WebP, up to 5 MB. TipMe crops it to a square and removes hidden details such as where it was taken."
        onSave={save}
        remove={{ label: 'Remove logo', onRemove: () => void removeLogo() }}
        status={done}
        error={error}
        disabled={busy}
        keepAlpha
      />
    </div>
  );
}

/** Section "Details" (PR B1): owners edit; a location manager reads the name only. */
export function DetailsCard({
  business,
  onChange,
}: {
  business: BusinessDetail;
  onChange?: (next: BusinessDetail) => void;
}) {
  const id = useId();
  const owner = business.you.role === 'owner';
  const form = useDetailsForm(business, onChange);
  const { draft, errors, line, busy, save } = form;

  const input = (
    key: keyof DetailsDraft,
    label: string,
    props: Partial<Parameters<typeof InputField>[0]> = {},
  ) => (
    <InputField
      id={`${id}-${key}`}
      label={label}
      value={draft[key]}
      error={errors[key]}
      onChange={(event) => form.type(key, event.target.value)}
      {...props}
    />
  );

  return (
    <div className="business-details">
      <Standing business={business} />
      {owner && <LogoField business={business} onChange={onChange} />}
      {owner ? (
        <form
          className="business-details__form"
          noValidate
          onSubmit={(event) => void save(event)}
        >
          {business.slugLocked ? (
            <div className="business-details__locked">
              <p>
                <span className="tm-hint">Business name</span>{' '}
                <strong data-testid="business-name">{business.name}</strong>
              </p>
              <p className="tm-hint">
                Your name was checked by TipMe. To change it, contact TipMe.
              </p>
            </div>
          ) : (
            input('name', 'Business name', { maxLength: 80, required: true })
          )}
          {business.slugLocked ? (
            <p className="tm-hint" data-testid="business-slug">
              Address on TipMe:{' '}
              <Link href={`/b/${business.slug}`}>/b/{business.slug}</Link>. It
              can’t change now that the business is verified, because printed
              codes use it.
            </p>
          ) : (
            input('slug', 'Address on TipMe', {
              maxLength: 40,
              required: true,
              autoCapitalize: 'none',
              spellCheck: false,
              hint: `/b/${draft.slug}. You can change it until TipMe verifies the business.`,
            })
          )}
          {input('contactName', 'Contact name', {
            maxLength: 80,
            required: true,
          })}
          {input('contactEmail', 'Contact email', {
            type: 'email',
            maxLength: 254,
            required: true,
          })}
          {input('contactPhone', 'Contact phone (optional)', {
            type: 'tel',
            maxLength: 32,
          })}
          <div className="business-details__send">
            <Button type="submit" variant="secondary" disabled={busy}>
              {busy ? 'Saving…' : 'Save details'}
            </Button>
            <StateLine tone={line.tone}>{line.text}</StateLine>
          </div>
        </form>
      ) : (
        <p className="tm-hint">
          Only an owner of {business.name} can change its details.
        </p>
      )}
    </div>
  );
}
