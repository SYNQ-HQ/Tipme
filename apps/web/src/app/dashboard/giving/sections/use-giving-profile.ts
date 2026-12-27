'use client';
import { useId, useState, type FormEvent } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  pickerFailure,
  type PickerOutcome,
} from '@/components/image-picker/image-picker';
import { usePrivateLogo } from '@/lib/business/logo';
import { keepTyped } from '@/lib/keep-typed';
import { PHOTO_LIMIT_BYTES, photoErrors } from '@/lib/photo-errors';
import { shrinkPhoto } from '@/lib/shrink-photo';
import {
  givingImagePreviewPath,
  refusalOf,
  updateGivingOrganisation,
  uploadGivingImage,
} from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_COPY.setup;

/**
 * The logo's or the cover's read and save, shared by today's Profile and the poster Profile (the
 * Giving board's G15), moved out of profile.tsx unchanged: the page photo's pipeline, previewed
 * through the admin's own read.
 */
export function useGivingImage({
  organisation,
  onChange,
  kind,
}: SectionProps & { kind: 'logo' | 'cover' }) {
  const path = givingImagePreviewPath(organisation.id, kind);
  const key = kind === 'logo' ? organisation.logoPath : organisation.coverPath;
  const shown = usePrivateLogo(path, key);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const save = async (picture: Blob): Promise<PickerOutcome> => {
    setBusy(true);
    setDone('');
    // A logo that already fits keeps its transparency; anything else is shrunk first.
    const keepsAlpha =
      kind === 'logo' &&
      (picture.type === 'image/png' || picture.type === 'image/webp') &&
      picture.size <= PHOTO_LIMIT_BYTES;
    const file = keepsAlpha ? picture : await shrinkPhoto(picture);
    if (file.size > PHOTO_LIMIT_BYTES) {
      setBusy(false);
      return { ok: false, message: photoErrors['PAYLOAD_TOO_LARGE']! };
    }
    const result = await uploadGivingImage(organisation.id, kind, file);
    setBusy(false);
    if (!result.ok) return pickerFailure(result.code);
    onChange(result.data);
    setDone(kind === 'logo' ? COPY.profile.logoSaved : COPY.profile.coverSaved);
    return { ok: true };
  };
  return { key, shown, busy, done, save };
}

export const draftOf = (organisation: GivingOrganisationDetail) => ({
  name: organisation.name,
  slug: organisation.slug,
  type: organisation.type,
  description: organisation.description ?? '',
  contactName: organisation.contact?.name ?? '',
  contactEmail: organisation.contact?.email ?? '',
  contactPhone: organisation.contact?.phone ?? '',
});
export type ProfileDraft = ReturnType<typeof draftOf>;

/**
 * Profile's state and save (spec §6.2), shared by today's section and the poster Profile, moved out
 * of profile.tsx. Text being typed stays when another save brings a newer organisation, on every
 * design (27 Dec 2026; it used to be put back). Owners and HQ admins edit it; only the owner changes the name, address
 * and type, and only until TipMe has verified the organisation.
 */
export function useGivingProfile({ organisation, onChange }: SectionProps) {
  const id = useId();
  const owner = organisation.role === 'owner';
  const pending = organisation.status === 'pending';
  const canRename = owner && pending;
  const [draft, setDraft] = useState(() => draftOf(organisation));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<{ tone: 'error' | 'status'; text: string }>({
    tone: 'status',
    text: '',
  });
  const [busy, setBusy] = useState(false);
  // A newer organisation from the page (a logo, a switch, a save) updates what isn't being typed.
  const [shown, setShown] = useState(organisation);
  if (shown !== organisation) {
    setShown(organisation);
    setDraft((typed) =>
      keepTyped(typed, draftOf(shown), draftOf(organisation)),
    );
  }
  const host = typeof window === 'undefined' ? '' : window.location.host;

  /** Answers whether it saved. */
  const save = async (event: FormEvent<HTMLFormElement>): Promise<boolean> => {
    event.preventDefault();
    if (busy) return false;
    setBusy(true);
    setErrors({});
    setLine({ tone: 'status', text: '' });
    const phone = draft.contactPhone.trim();
    const about = draft.description.trim();
    const result = await updateGivingOrganisation(organisation.id, {
      // Sent only while they can change: a locked field is never touched.
      ...(canRename
        ? { name: draft.name, slug: draft.slug, type: draft.type }
        : {}),
      description: about ? about : null,
      contactName: draft.contactName,
      contactEmail: draft.contactEmail,
      contactPhone: phone ? phone : null,
    });
    setBusy(false);
    if (result.ok) {
      onChange(result.data);
      // As it was saved (trimmed), unless it was typed in again meanwhile.
      setDraft((typed) => keepTyped(typed, draft, draftOf(result.data)));
      setLine({ tone: 'status', text: COPY.saved });
      return true;
    }
    const told = refusalOf(result, COPY.fields);
    setErrors(told.fields);
    if (told.form) setLine({ tone: 'error', text: told.form });
    return false;
  };

  return {
    id,
    pending,
    canRename,
    draft,
    setDraft,
    errors,
    line,
    busy,
    host,
    save,
  };
}
