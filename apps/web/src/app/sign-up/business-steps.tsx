'use client';
import { InputField, Skeleton, StateLine, Button } from '@tipme/ui';
import type { SetupField } from '@/lib/business/setup-form';
import { useBusinessSteps } from './use-business-steps';

// Business sign-up, Task D3: steps 3 and 4 of "For businesses", after the email code. Today's
// application fields (apply-form.tsx), split in two so a phone never scrolls far. The code just
// confirmed the email, which is the contact for TipMe. The business is made only at "Send to
// TipMe"; a logo chosen at step 3 is held here and uploaded right after (R17). The steps live in
// useBusinessSteps (shared with the poster form); this is today's markup.

export function BusinessSteps({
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

  if (!account) return <Skeleton label="Loading your account" />;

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
      <form
        ref={fields}
        className="auth-form business-steps"
        onSubmit={toLocation}
        noValidate
      >
        <h2>Tell us about your business.</h2>
        <p className="tm-hint">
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
          <input
            id={`${id}-logo`}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-describedby={`${id}-logo-hint`}
            onChange={(event) => setLogo(event.target.files?.[0] ?? null)}
          />
          <p className="tm-hint" id={`${id}-logo-hint`}>
            {logo ? `Chosen: ${logo.name}.` : 'Add one now or skip it.'} JPEG,
            PNG or WebP, up to 5 MB.
          </p>
        </div>
        <Button type="submit" variant="continue">
          Continue
        </Button>
      </form>
    );

  return (
    <form
      ref={fields}
      className="auth-form business-steps"
      onSubmit={(event) => void send(event)}
      noValidate
      aria-describedby={formError ? `${id}-form-error` : undefined}
    >
      <h2>Where do customers find you?</h2>
      <p className="tm-hint">
        Each place gets its own QR code. Start with one; add more once you’re
        verified.
      </p>
      <fieldset className="business-steps__group">
        <legend>Contact for TipMe</legend>
        {field('ownerName', 'Your name', 'contactName', {
          maxLength: 60,
          required: true,
          autoComplete: 'name',
        })}
        <p className="business-steps__email">{email}</p>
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
      <Button type="submit" variant="continue" disabled={busy}>
        {busy ? 'Sending…' : 'Send to TipMe'}
      </Button>
      <StateLine tone="error" id={`${id}-form-error`}>
        {formError}
      </StateLine>
      <Button variant="quiet" onClick={() => setStep('business')}>
        Back to your business
      </Button>
    </form>
  );
}
