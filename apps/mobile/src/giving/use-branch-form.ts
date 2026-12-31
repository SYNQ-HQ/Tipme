import { useState } from 'react';
import type {
  GivingBranchRow,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { suggestSlug } from '@/lib/business/setup-form';
import { addGivingBranch, updateGivingBranch } from '@/lib/giving/setup-api';
import { refusedBy } from '@/lib/redesign-giving-lists';
import type { Busy } from './parts';

/** A branch's name, city and link: a new one, or one there is. */
export function useBranchForm({
  organisation,
  branch,
  onSaved,
  busy,
  setBusy,
}: Busy & {
  organisation: GivingOrganisationDetail;
  /** Null: a new one. */
  branch: GivingBranchRow | null;
  onSaved: (branch: GivingBranchRow) => void;
}) {
  const [name, setName] = useState(branch?.name ?? '');
  const [city, setCity] = useState(branch?.city ?? '');
  const [slug, setSlug] = useState(branch?.slug ?? '');
  const [slugTyped, setSlugTyped] = useState(branch !== null);
  const [told, setTold] = useState<ReturnType<typeof refusedBy>>({
    fields: {},
    form: '',
  });
  const pending = organisation.status === 'pending';
  /** Whether it saved. */
  const save = async (): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setTold({ fields: {}, form: '' });
    const result = branch
      ? await updateGivingBranch(organisation.id, branch.id, {
          name,
          city,
          ...(pending && slug !== branch.slug ? { slug } : {}),
        })
      : await addGivingBranch(organisation.id, { name, slug, city });
    setBusy(false);
    if (result.ok) {
      onSaved(result.data);
      return true;
    }
    setTold(
      refusedBy(result, {
        name: 'Enter a name, up to 60 characters.',
        city: 'Enter a city, up to 60 characters.',
        ...(slug || slugTyped || name.trim()
          ? { slug: 'Use up to 30 small letters, numbers and hyphens.' }
          : {}),
      }),
    );
    return false;
  };
  return {
    name,
    setName: (next: string) => {
      setName(next);
      if (!slugTyped) setSlug(suggestSlug(next, 30));
    },
    city,
    setCity,
    slug,
    setSlug: (next: string) => {
      setSlugTyped(true);
      setSlug(next.toLowerCase());
    },
    /** Printed codes have it, once TipMe has checked the organisation. */
    slugOpen: !branch || pending,
    pending,
    told,
    save,
    changed: branch
      ? name !== branch.name || city !== branch.city || slug !== branch.slug
      : true,
  };
}
