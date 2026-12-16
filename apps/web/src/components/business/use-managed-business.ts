'use client';
import { useEffect, useState } from 'react';
import {
  managerNoteWording,
  type ManagedBusiness,
} from '@/lib/business/manager-note';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import { readSignedInHint } from '@/lib/signed-in-hint';

export { managerNoteWording, type ManagedBusiness };

// The business page's note for its own managers (BusinessProfile board, section 3): the roles read,
// moved out of BusinessManagerNote unchanged so the poster page (public board B1, 16 Dec 2026) shows
// the same note in its own markup. The wording is lib/business/manager-note.ts.

/**
 * The business at this address if the signed-in person manages it, else null. Asked in the browser
 * after the roles read, so the cached public HTML is the same for every visitor.
 */
export function useManagedBusiness(business: string): ManagedBusiness | null {
  const [managed, setManaged] = useState<ManagedBusiness | null>(null);
  useEffect(() => {
    // Signed-out visitors never ask the API who they are.
    if (!readSignedInHint()) return;
    const slug = business.toLowerCase();
    let live = true;
    void loadBusinessRoles().then((roles) => {
      if (live)
        setManaged(roles?.manages.find((row) => row.slug === slug) ?? null);
    });
    return () => {
      live = false;
    };
  }, [business]);
  return managed;
}
