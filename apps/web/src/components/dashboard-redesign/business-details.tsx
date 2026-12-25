'use client';
import Link from 'next/link';
import type { BusinessDetail } from '@tipme/contracts';
import {
  useBusinessLogo,
  useDetailsForm,
  type DetailsDraft,
} from '@/app/dashboard/business/sections/use-details';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { useWebOrigin } from '@/lib/business/codes-api';
import { AddressField } from './business-parts';
import { Pair } from './parts';
import { Field, Problem } from './settings-parts';

/** The logo, the name and address TipMe checked, and who TipMe writes to. */
export function BusinessDetails({
  business,
  onChange,
}: {
  business: BusinessDetail;
  onChange: (next: BusinessDetail) => void;
}) {
  const host = useWebOrigin().replace(/^https?:\/\//, '');
  if (business.you.role !== 'owner')
    return (
      <section className="dr-panel">
        <dl className="dr-pairs">
          <Pair label="Business name">{business.name}</Pair>
          <Pair label="Address on TipMe">
            {host}/b/{business.slug}
          </Pair>
        </dl>
        <p className="dr-soft">Only an owner can change these.</p>
      </section>
    );
  return (
    <section className="dr-panel">
      <Logo business={business} onChange={onChange} />
      <DetailsForm business={business} host={host} onChange={onChange} />
    </section>
  );
}

function Logo({
  business,
  onChange,
}: {
  business: BusinessDetail;
  onChange: (next: BusinessDetail) => void;
}) {
  const { logo, busy, error, done, save, removeLogo } = useBusinessLogo(
    business,
    onChange,
  );
  return (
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
      limits="JPEG, PNG or WebP, up to 5 MB"
      onSave={save}
      remove={{ label: 'Remove logo', onRemove: () => void removeLogo() }}
      status={done}
      error={error}
      disabled={busy}
      keepAlpha
    />
  );
}

function DetailsForm({
  business,
  host,
  onChange,
}: {
  business: BusinessDetail;
  host: string;
  onChange: (next: BusinessDetail) => void;
}) {
  const { draft, errors, line, busy, save, type } = useDetailsForm(
    business,
    onChange,
  );
  const locked = business.slugLocked;
  const field = (key: keyof DetailsDraft) => ({
    value: draft[key],
    error: errors[key],
    onChange: (event: { target: { value: string } }) =>
      type(key, event.target.value),
  });
  return (
    <form noValidate onSubmit={(event) => void save(event)}>
      <Field
        label="Business name"
        maxLength={80}
        disabled={locked}
        {...field('name')}
      />
      <AddressField
        label="Address on TipMe"
        before={`${host}/b/`}
        maxLength={40}
        disabled={locked}
        {...field('slug')}
      />
      {locked && (
        <p className="dr-hint">
          <Link className="dr-inline" href="/dashboard/help">
            Ask TipMe
          </Link>{' '}
          to change your name or address.
        </p>
      )}
      <h3 className="dr-seth">Contact for TipMe</h3>
      <p className="dr-soft">Customers don’t see this.</p>
      <Field label="Name" maxLength={80} {...field('contactName')} />
      <Field
        label="Email"
        type="email"
        maxLength={254}
        {...field('contactEmail')}
      />
      <Field
        label="Phone, if you like"
        type="tel"
        maxLength={32}
        {...field('contactPhone')}
      />
      <Problem text={line.tone === 'error' ? line.text : ''} />
      <div className="dr-acts">
        <button
          type="submit"
          className="dr-btn dr-btn--purple"
          aria-busy={busy}
        >
          Save
        </button>
        <p role="status" className="dr-soft">
          {line.tone === 'status' ? line.text : ''}
        </p>
      </div>
    </form>
  );
}
