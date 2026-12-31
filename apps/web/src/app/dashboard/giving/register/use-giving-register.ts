'use client';
import { useRouter } from 'next/navigation';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { GivingOrgType } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useAccount } from '@/components/account/account-context';
import { RecipientContext } from '@/components/account/recipient-context';
import { suggestSlug } from '@/lib/business/setup-form';
import {
  announceGivingRolesChanged,
  refusalOf,
  registerGivingOrganisation,
  uploadGivingImage,
} from '@/lib/giving/setup-api';
import { useNewLogo } from '@/lib/use-new-logo';

const COPY = GIVING_COPY.setup;

export type RegisterFields = {
  name: string;
  slug: string;
  type: GivingOrgType;
  description: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
};

/**
 * Register an organisation's state and action (spec §6.2), shared by today's form and the poster
 * Register an organisation (the Giving board's G8), moved out of register-form.tsx unchanged: the
 * confirmed-email check, the fields and the suggested address, the register call, and where it goes
 * on success (the new organisation's Giving page) or what it says when refused. A logo chosen here
 * is sent once there is an organisation; if that fails, `logoLost` is the one made without it, and
 * the screen says so before it goes anywhere.
 */
export function useGivingRegister() {
  const id = useId();
  const router = useRouter();
  const profile = useContext(RecipientContext)?.profile ?? null;
  const { account } = useAccount();
  const emailVerified = account?.emailVerified ?? false;
  const [host] = useState(() =>
    typeof window === 'undefined' ? 'usetipme.xyz' : window.location.host,
  );
  const [form, setForm] = useState<RegisterFields>({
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
  const logo = useNewLogo();
  const [logoLost, setLogoLost] = useState<{ id: string; name: string } | null>(
    null,
  );
  const fields = useRef<HTMLFormElement>(null);
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (refused)
      fields.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [refused]);

  const set = (key: keyof RegisterFields, value: string) =>
    setForm((current) => ({
      ...current,
      [key]: value,
      ...(key === 'name' && !slugTyped ? { slug: suggestSlug(value, 40) } : {}),
    }));

  /** The address, typed by hand: no longer suggested from the name. */
  const typeSlug = (value: string) => {
    setSlugTyped(true);
    set('slug', value.toLowerCase());
  };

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
      const { id: made, name } = result.data;
      const sent =
        logo.file && (await uploadGivingImage(made, 'logo', logo.file));
      announceGivingRolesChanged();
      if (sent && !sent.ok) {
        setBusy(false);
        setLogoLost({ id: made, name });
      } else router.push(`/dashboard/giving?org=${encodeURIComponent(made)}`);
      return;
    }
    setBusy(false);
    const told = refusalOf(result, COPY.fields);
    setErrors(told.fields);
    setFormError(told.form);
    setRefused((n) => n + 1);
  };

  return {
    id,
    emailVerified,
    host,
    form,
    set,
    typeSlug,
    errors,
    formError,
    busy,
    logo,
    logoLost,
    fields,
    submit,
  };
}
