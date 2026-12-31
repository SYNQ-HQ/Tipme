'use client';
import { useContext, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { RecipientContext } from '@/components/account/recipient-context';
import { useAccount } from '@/components/account/account-context';
import {
  announceRolesChanged,
  applyForBusiness,
} from '@/lib/business/setup-api';
import {
  setupFieldErrors,
  suggestSlug,
  type SetupField,
} from '@/lib/business/setup-form';
import { uploadBusinessLogo } from '@/lib/business/logo';
import { useNewLogo } from '@/lib/use-new-logo';

/**
 * Create a business: the form's state, its address suggestions and its one request, shared by
 * today's form and the poster's (moved out of apply-form.tsx unchanged).
 */
export function useApplyForm() {
  // The login's own email (business sign-up: a login with no page applies too); the page's name
  // when there is one.
  const profile = useContext(RecipientContext)?.profile ?? null;
  const { account } = useAccount();
  const emailVerified = account?.emailVerified ?? false;
  // Drawn in the browser only (the dashboard waits for the signed-in profile), so this is safe.
  const [host] = useState(() =>
    typeof window === 'undefined' ? 'usetipme.xyz' : window.location.host,
  );
  const [form, setForm] = useState({
    name: '',
    slug: '',
    locationName: '',
    locationSlug: '',
    address: '',
    contactName: profile?.displayName ?? '',
    contactEmail: emailVerified ? (account?.email ?? '') : '',
    contactPhone: '',
  });
  // Suggested from the names until the person types an address of their own.
  const [slugTyped, setSlugTyped] = useState({
    business: false,
    location: false,
  });
  const [errors, setErrors] = useState<Partial<Record<SetupField, string>>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<BusinessDetail | null>(null);
  const logo = useNewLogo();
  /** The business was made, and its logo didn't save: it can be added in Details. */
  const [logoLost, setLogoLost] = useState(false);
  const fields = useRef<HTMLFormElement>(null);
  const done = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (made) done.current?.querySelector<HTMLElement>('a, button')?.focus();
  }, [made]);
  // After a refusal has drawn its errors, focus goes to the first field that needs fixing.
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (refused)
      fields.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [refused]);

  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === 'name' && !slugTyped.business)
        next.slug = suggestSlug(value, 40);
      if (key === 'locationName' && !slugTyped.location)
        next.locationSlug = suggestSlug(value, 30);
      return next;
    });

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setFormError('');
    const phone = form.contactPhone.trim();
    const result = await applyForBusiness({
      name: form.name,
      slug: form.slug,
      contactName: form.contactName,
      contactEmail: form.contactEmail,
      ...(phone ? { contactPhone: phone } : {}),
      location: {
        name: form.locationName,
        slug: form.locationSlug,
        address: form.address,
      },
    });
    if (result.ok) {
      const sent =
        logo.file && (await uploadBusinessLogo(result.data.id, logo.file));
      setLogoLost(sent !== null && !sent.ok);
      setBusy(false);
      announceRolesChanged();
      setMade(sent?.ok ? sent.data : result.data);
      return;
    }
    setBusy(false);
    const told = setupFieldErrors(result, {
      locationSlug: form.locationSlug,
    });
    setErrors(told.fields);
    setFormError(told.form ?? '');
    setRefused((n) => n + 1);
  };

  return {
    emailVerified,
    host,
    form,
    set,
    setSlugTyped,
    errors,
    formError,
    busy,
    made,
    logo,
    logoLost,
    fields,
    done,
    submit,
  };
}

export type ApplyFormModel = ReturnType<typeof useApplyForm>;
