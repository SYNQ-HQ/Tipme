import { useState } from 'react';
import type { BusinessDetail, BusinessLocationView } from '@tipme/contracts';
import { addLocation, updateLocation } from '@/lib/business/setup-api';
import {
  setupFieldErrors,
  suggestSlug,
  type SetupField,
} from '@/lib/business/setup-form';
import { useRun } from './sheets';

/** A place's name, address and the end of its link, new or changed, without its drawing. */
export function usePlaceForm({
  business,
  place,
  onFull,
  onSaved,
}: {
  business: BusinessDetail;
  /** Null: a new one. */
  place: BusinessLocationView | null;
  /** The plan has no room for one more. */
  onFull: () => void;
  onSaved: (next: BusinessDetail, words: string) => void;
}) {
  const [name, setNameState] = useState(place?.name ?? '');
  const [slug, setSlugState] = useState(place?.slug ?? '');
  const [slugTyped, setSlugTyped] = useState(place !== null);
  const [address, setAddress] = useState(place?.address ?? '');
  const [errors, setErrors] = useState<Partial<Record<SetupField, string>>>({});
  const { busy, problem, go } = useRun();
  const locked = place !== null && business.slugLocked;
  /** True once it was saved. */
  const save = async () => {
    let done = false;
    await go(async () => {
      setErrors({});
      const result = place
        ? await updateLocation(business.id, place.id, {
            name,
            address,
            ...(locked ? {} : { slug }),
          })
        : await addLocation(business.id, { name, slug, address });
      if (result.ok) {
        done = true;
        return onSaved(result.data, place ? 'Saved' : 'Added');
      }
      if (result.code === 'BUSINESS_LOCATION_LIMIT') return onFull();
      const told = setupFieldErrors(result, {
        locationAtTop: true,
        locationSlug: slug,
      });
      setErrors(told.fields);
      return told.form;
    });
    return done;
  };
  return {
    name,
    slug,
    address,
    errors,
    busy,
    /** What is wrong with none of the fields in particular, or ''. */
    problem,
    /** Printed codes have the link, so it stays. */
    locked,
    changed: place
      ? name !== place.name || slug !== place.slug || address !== place.address
      : name !== '' || address !== '',
    setName: (text: string) => {
      setNameState(text);
      if (!slugTyped) setSlugState(suggestSlug(text, 30));
    },
    setSlug: (text: string) => {
      setSlugTyped(true);
      setSlugState(text);
    },
    setAddress,
    save,
  };
}
