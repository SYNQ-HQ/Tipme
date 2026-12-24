'use client';
import { useState, type FormEvent } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import {
  pickerFailure,
  type PickerOutcome,
} from '@/components/image-picker/image-picker';
import {
  removeBusinessLogo,
  uploadBusinessLogo,
  useManagedLogo,
} from '@/lib/business/logo';
import { updateBusiness } from '@/lib/business/setup-api';
import { setupFieldErrors, type SetupField } from '@/lib/business/setup-form';
import { PHOTO_LIMIT_BYTES, photoErrors } from '@/lib/photo-errors';
import { shrinkPhoto } from '@/lib/shrink-photo';

// A business's logo and details: the fields, checks and requests, shared by today's Details section
// and the redesigned Business (moved out of details.tsx unchanged).

type OnChange = (next: BusinessDetail) => void;

/**
 * Owners: the square logo the public pages show beside the name (the initial without one). The
 * page photo's pipeline: the same limits, and TipMe re-encodes it without hidden details.
 */
export function useBusinessLogo(business: BusinessDetail, onChange?: OnChange) {
  const logo = useManagedLogo(business);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  /** The positioned square from the picker; nothing is sent before Save. */
  const save = async (picture: Blob): Promise<PickerOutcome> => {
    setBusy(true);
    setError('');
    setDone('');
    // A PNG or WebP that already fits is sent as it is, so a transparent logo stays transparent;
    // anything else is shrunk first, like a page photo (a phone photo uploads in seconds).
    const keepsAlpha =
      (picture.type === 'image/png' || picture.type === 'image/webp') &&
      picture.size <= PHOTO_LIMIT_BYTES;
    const logoFile = keepsAlpha ? picture : await shrinkPhoto(picture);
    if (logoFile.size > PHOTO_LIMIT_BYTES) {
      setBusy(false);
      return { ok: false, message: photoErrors['PAYLOAD_TOO_LARGE']! };
    }
    const result = await uploadBusinessLogo(business.id, logoFile);
    setBusy(false);
    if (!result.ok) return pickerFailure(result.code);
    onChange?.(result.data);
    setDone('Logo saved.');
    return { ok: true };
  };
  const removeLogo = async () => {
    setBusy(true);
    setError('');
    setDone('');
    const result = await removeBusinessLogo(business.id);
    setBusy(false);
    if (result.ok) {
      onChange?.(result.data);
      setDone('Logo removed.');
    } else
      setError(
        photoErrors[result.code] ?? 'We couldn’t save that. Please try again.',
      );
  };
  return { logo, busy, error, done, save, removeLogo };
}

const draftOf = (business: BusinessDetail) => ({
  name: business.name,
  slug: business.slug,
  contactName: business.contact.name,
  contactEmail: business.contact.email,
  contactPhone: business.contact.phone ?? '',
});

export type DetailsDraft = ReturnType<typeof draftOf>;

export function useDetailsForm(business: BusinessDetail, onChange?: OnChange) {
  const [draft, setDraft] = useState(() => draftOf(business));
  const [errors, setErrors] = useState<Partial<Record<SetupField, string>>>({});
  const [line, setLine] = useState<{ tone: 'error' | 'status'; text: string }>({
    tone: 'status',
    text: '',
  });
  const [busy, setBusy] = useState(false);
  // A newer business from the page (a save here or elsewhere) resets the fields to it.
  const [shown, setShown] = useState(business);
  if (shown !== business) {
    setShown(business);
    setDraft(draftOf(business));
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setLine({ tone: 'status', text: '' });
    const phone = draft.contactPhone.trim();
    const result = await updateBusiness(business.id, {
      // Locked with the slug once verified: sent only while it can change.
      ...(business.slugLocked ? {} : { name: draft.name }),
      contactName: draft.contactName,
      contactEmail: draft.contactEmail,
      contactPhone: phone ? phone : null,
      ...(business.slugLocked ? {} : { slug: draft.slug }),
    });
    setBusy(false);
    if (result.ok) {
      onChange?.(result.data);
      setLine({ tone: 'status', text: 'Saved.' });
      return;
    }
    const told = setupFieldErrors(result);
    setErrors(told.fields);
    if (told.form) setLine({ tone: 'error', text: told.form });
  };

  return {
    draft,
    errors,
    line,
    busy,
    save,
    type: (key: keyof DetailsDraft, value: string) =>
      setDraft((current) => ({ ...current, [key]: value })),
  };
}
