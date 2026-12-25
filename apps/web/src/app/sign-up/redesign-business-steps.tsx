'use client';
import { useEffect, type ReactNode } from 'react';
import { InputField } from '@tipme/ui';
import { JoinCard } from '@/components/pub/join-card';
import { PrefixField } from '@/components/pub/prefix-field';
import { PubButton, PubNote, PubSkeleton } from '@/components/pub/pub-parts';
import type { SetupField } from '@/lib/business/setup-form';
import { useBusinessSteps } from './use-business-steps';

/**
 * Business sign up's two steps: the business, then its first place. The fields, checks, request, logo
 * upload and landing are today's (useBusinessSteps).
 */
export function RedesignBusinessSteps({
  onStepChange,
  top,
}: {
  onStepChange: (step: 'business' | 'location') => void;
  top: ReactNode;
}) {
  const {
    id,
    account,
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
  // The first step is drawn once the account is read, after the hook's own move to its first field.
  const read = account !== null;
  useEffect(() => {
    if (read) fields.current?.querySelector<HTMLElement>('input')?.focus();
  }, [read, fields]);
  if (!account)
    return (
      <JoinCard>
        {top}
        <PubSkeleton label="Loading your account" />
      </JoinCard>
    );
  const peek = busy
    ? 'busy'
    : formError
      ? 'oops'
      : Object.keys(errors).length > 0
        ? 'wonder'
        : 'glad';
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
      <JoinCard peek={peek}>
        {top}
        <form
          ref={fields}
          className="pub-form"
          onSubmit={toLocation}
          noValidate
        >
          <h1>Your business</h1>
          <p className="pub-lede">
            Customers see this on your page and QR codes. You can change it
            later.
          </p>
          {field('name', 'Business name', 'name', {
            maxLength: 80,
            required: true,
            autoComplete: 'organization',
          })}
          <PrefixField
            id={`${id}-slug`}
            label="Link"
            prefix={`${host}/b/`}
            maxLength={40}
            required
            value={form.slug}
            error={errors.slug}
            onChange={(event) => {
              setSlugTyped((typed) => ({ ...typed, business: true }));
              set('slug', event.target.value.toLowerCase());
            }}
          />
          <div className="tm-field">
            <label htmlFor={`${id}-logo`}>Logo, if you have one</label>
            <span className="pub-file">
              <span aria-hidden="true">
                {logo ? 'Change the picture' : 'Choose a picture'}
              </span>
              <input
                id={`${id}-logo`}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-describedby={`${id}-logo-hint`}
                onChange={(event) => setLogo(event.target.files?.[0] ?? null)}
              />
            </span>
            <p className="pub-hint" id={`${id}-logo-hint`}>
              {logo ? `${logo.name}. ` : ''}JPEG, PNG or WebP, up to 5 MB.
            </p>
          </div>
          <PubButton kind="go" type="submit">
            Continue
          </PubButton>
        </form>
      </JoinCard>
    );

  return (
    <JoinCard peek={peek}>
      {top}
      <form
        ref={fields}
        className="pub-form"
        onSubmit={(event) => void send(event)}
        noValidate
        aria-describedby={formError ? `${id}-form-error` : undefined}
      >
        <h1>Where do customers find you?</h1>
        <p className="pub-lede">
          Start with one place. You can add more once TipMe has checked your
          business.
        </p>
        {field('locationName', 'Place name', 'location.name', {
          maxLength: 60,
          required: true,
        })}
        <PrefixField
          id={`${id}-locationSlug`}
          label="Link"
          prefix={`/b/${form.slug}/`}
          maxLength={30}
          required
          value={form.locationSlug}
          error={errors['location.slug']}
          onChange={(event) => {
            setSlugTyped((typed) => ({ ...typed, location: true }));
            set('locationSlug', event.target.value.toLowerCase());
          }}
        />
        {field('address', 'Street address', 'location.address', {
          maxLength: 200,
          required: true,
          autoComplete: 'street-address',
        })}
        <fieldset className="pub-set">
          <legend>For TipMe only</legend>
          {field('ownerName', 'Your name', 'contactName', {
            maxLength: 60,
            required: true,
            autoComplete: 'name',
          })}
          {field('contactPhone', 'Phone, if you like', 'contactPhone', {
            type: 'tel',
            maxLength: 32,
            autoComplete: 'tel',
            hint: 'Customers don’t see your name, email or phone.',
          })}
        </fieldset>
        {formError && (
          <div id={`${id}-form-error`}>
            <PubNote tone="bad">{formError}</PubNote>
          </div>
        )}
        <div className="pub-acts">
          <PubButton kind="go" type="submit" busy={busy}>
            {busy ? 'Sending' : 'Send to TipMe'}
          </PubButton>
          <PubButton disabled={busy} onClick={() => setStep('business')}>
            Back
          </PubButton>
        </div>
      </form>
    </JoinCard>
  );
}
