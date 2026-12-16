'use client';
import { useRef } from 'react';
import { InputField, StateLine } from '@tipme/ui';
import {
  CardSkeleton,
  GoButton,
} from '@/components/account-poster/account-poster';
import type { SetupField } from '@/lib/business/setup-form';
import { useBusinessSteps } from './use-business-steps';

/**
 * Business sign-up's steps 3 and 4 in the poster card (account entry board A4). The steps are
 * today's (useBusinessSteps): the same fields, checks, request, logo upload and landing. The logo
 * is the same file input, drawn as the board's file row (its name and a "Choose file" pill).
 */
export function PosterBusinessSteps({
  onStepChange,
}: {
  onStepChange: (step: 'business' | 'location') => void;
}) {
  const {
    id,
    account,
    email,
    step,
    setStep,
    host,
    form,
    set,
    setSlugTyped,
    logo,
    setLogo,
    errors,
    formError,
    busy,
    fields,
    toLocation,
    send,
  } = useBusinessSteps({ onStepChange });
  const file = useRef<HTMLInputElement>(null);

  if (!account) return <CardSkeleton label="Loading your account" />;

  const field = (
    key: keyof typeof form,
    label: string,
    error: SetupField,
    props: Partial<Parameters<typeof InputField>[0]> = {},
  ) => (
    <InputField
      id={`${id}-${key}`}
      label={label}
      value={form[key]}
      error={errors[error]}
      onChange={(event) => set(key, event.target.value)}
      {...props}
    />
  );

  if (step === 'business')
    return (
      <form ref={fields} className="acx-form" onSubmit={toLocation} noValidate>
        <h2>Tell us about your business.</h2>
        <p className="acx-p1">
          This is what customers see on your page and on your QR codes. You can
          change it later.
        </p>
        {field('name', 'Business name', 'name', {
          maxLength: 80,
          required: true,
          autoComplete: 'organization',
        })}
        {field('slug', 'Address on TipMe', 'slug', {
          maxLength: 40,
          required: true,
          autoCapitalize: 'none',
          spellCheck: false,
          hint: `${host}/b/${form.slug || 'your-business'}`,
          onChange: (event) => {
            setSlugTyped((typed) => ({ ...typed, business: true }));
            set('slug', event.target.value.toLowerCase());
          },
        })}
        <div className="tm-field">
          <label htmlFor={`${id}-logo`}>Logo (optional)</label>
          {/* The real input, hidden but focusable (its ring is drawn on the row); a press on the
              row opens it, as the pill says. */}
          <div
            className="acx-file"
            onClick={(event) => {
              if (event.target !== file.current) file.current?.click();
            }}
          >
            <span aria-hidden="true">
              {logo ? logo.name : 'No file chosen'}
            </span>
            <span className="acx-pill" aria-hidden="true">
              Choose file
            </span>
            <input
              ref={file}
              id={`${id}-logo`}
              type="file"
              className="acx-file__input"
              accept="image/jpeg,image/png,image/webp"
              aria-describedby={`${id}-logo-hint`}
              onChange={(event) => setLogo(event.target.files?.[0] ?? null)}
            />
          </div>
          <p className="tm-hint" id={`${id}-logo-hint`}>
            {logo ? `Chosen: ${logo.name}.` : 'Add one now or skip it.'} JPEG,
            PNG or WebP, up to 5 MB.
          </p>
        </div>
        <GoButton>Continue</GoButton>
      </form>
    );

  return (
    <form
      ref={fields}
      className="acx-form"
      onSubmit={(event) => void send(event)}
      noValidate
      aria-describedby={formError ? `${id}-form-error` : undefined}
    >
      <h2>Where do customers find you?</h2>
      <p className="acx-p1">
        Each place gets its own QR code. Start with one; add more once you’re
        verified.
      </p>
      <fieldset className="acx-fs">
        <legend>Contact for TipMe</legend>
        {field('ownerName', 'Your name', 'contactName', {
          maxLength: 60,
          required: true,
          autoComplete: 'name',
        })}
        <p className="acx-mail">{email}</p>
        <p className="tm-hint">Only you and TipMe staff see this.</p>
      </fieldset>
      {field('locationName', 'Location name', 'location.name', {
        maxLength: 60,
        required: true,
      })}
      {field('locationSlug', 'Location address on TipMe', 'location.slug', {
        maxLength: 30,
        required: true,
        autoCapitalize: 'none',
        spellCheck: false,
        hint: `${host}/b/${form.slug || 'your-business'}/${form.locationSlug || 'location'}`,
        onChange: (event) => {
          setSlugTyped((typed) => ({ ...typed, location: true }));
          set('locationSlug', event.target.value.toLowerCase());
        },
      })}
      {field('address', 'Street address', 'location.address', {
        maxLength: 200,
        required: true,
        autoComplete: 'street-address',
      })}
      {field('contactPhone', 'Contact phone (optional)', 'contactPhone', {
        type: 'tel',
        maxLength: 32,
        autoComplete: 'tel',
      })}
      <GoButton busy={busy}>{busy ? 'Sending…' : 'Send to TipMe'}</GoButton>
      <StateLine tone="error" id={`${id}-form-error`}>
        {formError}
      </StateLine>
      <div className="acx-q">
        <button
          type="button"
          className="acx-glink"
          onClick={() => setStep('business')}
        >
          Back to your business
        </button>
      </div>
    </form>
  );
}
