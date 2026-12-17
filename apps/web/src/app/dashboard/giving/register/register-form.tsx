'use client';
import Link from 'next/link';
import { GIVING_ORG_TYPES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Slip, StateLine, TextareaField } from '@tipme/ui';
import { useGivingRegister, type RegisterFields } from './use-giving-register';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.register;

/**
 * Register an organisation (spec §6.2): signed in with a confirmed email, with the person's own
 * account. It is set up at once (six default categories) and opens in the dashboard; it takes no
 * gifts until TipMe has verified it, and the Giving tab's checklist takes the owner to verification.
 * Its state and action are useGivingRegister(), shared with the poster form.
 */
export function RegisterForm() {
  const {
    id,
    emailVerified,
    host,
    form,
    set,
    typeSlug,
    errors,
    formError,
    busy,
    fields,
    submit,
  } = useGivingRegister();

  if (!emailVerified)
    return (
      <div className="dashboard-section business-apply">
        <h1>{WORDS.title}</h1>
        <Slip
          tone="unsure"
          title={WORDS.confirmEmailTitle}
          actions={<Link href="/dashboard/settings">{WORDS.goToSettings}</Link>}
        >
          <p>{WORDS.confirmEmailBody}</p>
        </Slip>
      </div>
    );

  const field = (
    key: Exclude<keyof RegisterFields, 'type' | 'description'>,
    label: string,
    props: Partial<Parameters<typeof InputField>[0]> = {},
  ) => (
    <InputField
      id={`${id}-${key}`}
      label={label}
      value={form[key]}
      error={errors[key]}
      onChange={(event) => set(key, event.target.value)}
      {...props}
    />
  );

  return (
    <div className="dashboard-section business-apply">
      <h1>{WORDS.title}</h1>
      <p className="tm-hint">{WORDS.lead}</p>
      <form
        ref={fields}
        className="business-apply__form"
        noValidate
        onSubmit={(event) => void submit(event)}
        aria-describedby={formError ? `${id}-form-error` : undefined}
      >
        <fieldset className="business-apply__group">
          <legend>{WORDS.aboutGroup}</legend>
          {field('name', WORDS.name, {
            maxLength: 80,
            required: true,
            autoComplete: 'organization',
          })}
          {field('slug', WORDS.slug, {
            maxLength: 40,
            required: true,
            autoCapitalize: 'none',
            spellCheck: false,
            hint: `${host}/give/${form.slug || 'your-organisation'}`,
            onChange: (event) => typeSlug(event.target.value),
          })}
          <div className="tm-field">
            <label htmlFor={`${id}-type`}>{WORDS.type}</label>
            <select
              id={`${id}-type`}
              className="tm-input"
              value={form.type}
              onChange={(event) => set('type', event.target.value)}
            >
              {GIVING_ORG_TYPES.map((type) => (
                <option key={type} value={type}>
                  {COPY.types[type]}
                </option>
              ))}
            </select>
          </div>
          <TextareaField
            id={`${id}-description`}
            label={WORDS.description}
            hint={WORDS.descriptionHint}
            maxLength={500}
            value={form.description}
            error={errors['description']}
            onChange={(event) => set('description', event.target.value)}
          />
        </fieldset>
        <fieldset className="business-apply__group">
          <legend>{WORDS.contactGroup}</legend>
          <p className="tm-hint">{WORDS.contactHint}</p>
          {field('contactName', WORDS.contactName, {
            maxLength: 80,
            required: true,
            autoComplete: 'name',
          })}
          {field('contactEmail', WORDS.contactEmail, {
            type: 'email',
            maxLength: 254,
            required: true,
            autoComplete: 'email',
          })}
          {field('contactPhone', WORDS.contactPhone, {
            type: 'tel',
            maxLength: 32,
            autoComplete: 'tel',
          })}
        </fieldset>
        <div className="business-apply__send">
          <Button type="submit" variant="continue" disabled={busy}>
            {busy ? WORDS.sending : WORDS.submit}
          </Button>
          <StateLine tone="error" id={`${id}-form-error`}>
            {formError}
          </StateLine>
        </div>
      </form>
    </div>
  );
}
