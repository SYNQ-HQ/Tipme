'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { MyAccount } from '@tipme/contracts';
import { uploadBusinessLogo } from '@/lib/business/logo';
import {
  announceRolesChanged,
  applyForBusiness,
} from '@/lib/business/setup-api';
import {
  setupFieldErrors,
  suggestSlug,
  type SetupField,
} from '@/lib/business/setup-form';
import { PHOTO_LIMIT_BYTES } from '@/lib/photo-errors';
import { apiFetch } from '@/lib/session-client';
import { shrinkPhoto } from '@/lib/shrink-photo';
import { forgetSignUpPlace } from '@/lib/sign-up-place';

const BUSINESS_FIELDS: SetupField[] = ['name', 'slug'];

/**
 * Business sign-up's steps 3 and 4 (Task D3), shared by today's form (business-steps.tsx) and the
 * poster one (account entry board A4, behind the dashboard_poster switch). Moved out of
 * BusinessSteps unchanged: the same fields, checks, request, logo upload and landing.
 */
export function useBusinessSteps({
  onStepChange,
}: {
  onStepChange: (step: 'business' | 'location') => void;
}) {
  const id = useId();
  const router = useRouter();
  const [account, setAccount] = useState<MyAccount | null>(null);
  const [step, setStepState] = useState<'business' | 'location'>('business');
  const setStep = (next: 'business' | 'location') => {
    setStepState(next);
    onStepChange(next);
  };
  const [host] = useState(() =>
    typeof window === 'undefined' ? 'usetipme.xyz' : window.location.host,
  );
  const [form, setForm] = useState({
    name: '',
    slug: '',
    ownerName: '',
    locationName: '',
    locationSlug: '',
    address: '',
    contactPhone: '',
  });
  const [slugTyped, setSlugTyped] = useState({
    business: false,
    location: false,
  });
  const [logo, setLogo] = useState<File | null>(null);
  const [errors, setErrors] = useState<Partial<Record<SetupField, string>>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const fields = useRef<HTMLFormElement>(null);
  const [refused, setRefused] = useState(0);

  useEffect(() => {
    void apiFetch<MyAccount>('/v1/me/account').then((result) => {
      if (result.ok) setAccount(result.data);
    });
  }, []);
  // Each step starts at its first field; after a refusal, at the first field to fix.
  useEffect(() => {
    const first = fields.current?.querySelector<HTMLElement>(
      refused ? '[aria-invalid="true"]' : 'input',
    );
    first?.focus();
  }, [step, refused]);

  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === 'name' && !slugTyped.business)
        next.slug = suggestSlug(value, 40);
      if (key === 'locationName' && !slugTyped.location)
        next.locationSlug = suggestSlug(value, 30);
      return next;
    });

  const email = account?.emailVerified ? account.email : null;

  const toLocation = (event: FormEvent) => {
    event.preventDefault();
    const missing: Partial<Record<SetupField, string>> = {};
    if (!form.name.trim()) missing.name = 'Enter your business’s name.';
    if (!form.slug.trim()) missing.slug = 'Choose an address on TipMe.';
    setErrors(missing);
    if (Object.keys(missing).length > 0) {
      setRefused((n) => n + 1);
      return;
    }
    setStep('location');
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !email) return;
    setBusy(true);
    setErrors({});
    setFormError('');
    const phone = form.contactPhone.trim();
    const result = await applyForBusiness({
      name: form.name,
      slug: form.slug,
      contactName: form.ownerName,
      contactEmail: email,
      ownerName: form.ownerName,
      ...(phone ? { contactPhone: phone } : {}),
      location: {
        name: form.locationName,
        slug: form.locationSlug,
        address: form.address,
      },
    });
    if (!result.ok) {
      setBusy(false);
      const told = setupFieldErrors(result, {
        locationSlug: form.locationSlug,
      });
      setErrors(told.fields);
      setFormError(told.form ?? '');
      // A name or address problem is fixed on the step that asked for it.
      if (BUSINESS_FIELDS.some((key) => told.fields[key])) setStep('business');
      setRefused((n) => n + 1);
      return;
    }
    announceRolesChanged();
    // The business is made; a logo that fails to upload can be added from the business (R17).
    if (logo) {
      const keeps =
        (logo.type === 'image/png' || logo.type === 'image/webp') &&
        logo.size <= PHOTO_LIMIT_BYTES;
      const file = keeps ? logo : await shrinkPhoto(logo).catch(() => null);
      if (file && file.size <= PHOTO_LIMIT_BYTES)
        await uploadBusinessLogo(result.data.id, file);
    }
    forgetSignUpPlace();
    router.replace(`/dashboard/business?business=${result.data.id}`);
  };

  return {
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
  };
}
