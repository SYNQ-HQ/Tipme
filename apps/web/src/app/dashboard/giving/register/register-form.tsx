'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { GIVING_ORG_TYPES, type GivingOrgType } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Slip, StateLine, TextareaField } from '@tipme/ui';
import { useAccount } from '@/components/account/account-context';
import { RecipientContext } from '@/components/account/recipient-context';
import { suggestSlug } from '@/lib/business/setup-form';
import {
  announceGivingRolesChanged,
  refusalOf,
  registerGivingOrganisation,
} from '@/lib/giving/setup-api';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.register;

/**
 * Register an organisation (spec §6.2): signed in with a confirmed email, with the person's own
 * account. It is set up at once (six default categories) and opens in the dashboard; it takes no
 * gifts until TipMe has verified it, and the Giving tab's checklist takes the owner to verification.
 */
export function RegisterForm() {
  const id = useId();
  const router = useRouter();
  const profile = useContext(RecipientContext)?.profile ?? null;
  const { account } = useAccount();
  const emailVerified = account?.emailVerified ?? false;
  const [host] = useState(() =>
    typeof window === 'undefined' ? 'usetipme.xyz' : window.location.host,
  );
  const [form, setForm] = useState({
    name: '',
    slug: '',
    type: 'church' as GivingOrgType,
    description: '',
    contactName: profile?.displayName ?? '',
    contactEmail: emailVerified ? (account?.email ?? '') : '',
    contactPhone: '',
  });
  const [slugTyped, setSlugTyped] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const fields = useRef<HTMLFormElement>(null);
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (refused)
      fields.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [refused]);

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

  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({
      ...current,
      [key]: value,
      ...(key === 'name' && !slugTyped ? { slug: suggestSlug(value, 40) } : {}),
    }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setFormError('');
    const phone = form.contactPhone.trim();
    const about = form.description.trim();
    const result = await registerGivingOrganisation({
      name: form.name,
      slug: form.slug,
      type: form.type,
      contactName: form.contactName,
      contactEmail: form.contactEmail,
      ...(phone ? { contactPhone: phone } : {}),
      ...(about ? { description: about } : {}),
    });
    if (result.ok) {
      announceGivingRolesChanged();
      router.push(
        `/dashboard/giving?org=${encodeURIComponent(result.data.id)}`,
      );
      return;
    }
    setBusy(false);
    const told = refusalOf(result, COPY.fields);
    setErrors(told.fields);
    setFormError(told.form);
    setRefused((n) => n + 1);
  };

  const field = (
    key: Exclude<keyof typeof form, 'type' | 'description'>,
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
            onChange: (event) => {
              setSlugTyped(true);
              set('slug', event.target.value.toLowerCase());
            },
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
