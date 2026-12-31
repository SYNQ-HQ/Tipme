import { useState } from 'react';
import type { GivingBranchRow, GivingIcon } from '@tipme/contracts';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import type {
  AddCategoryProps,
  CategoryRowProps,
} from '@/app/dashboard/giving/sections/use-giving-categories';
import { suggestSlug } from '@/lib/business/setup-form';
import {
  addGivingCategory,
  archiveGivingCategory,
  deleteGivingCategory,
  updateGivingCategory,
} from '@/lib/giving/setup-api';
import { refusedBy, whyRefused } from '@/lib/redesign-giving-lists';
import type { Busy } from './parts';

// Adding, changing and taking away a purpose: what is typed, what is sent, and what a refusal says.

const NAME = 'Enter a name, up to 40 characters.';
const ADDRESS = 'Use up to 30 small letters, numbers and hyphens.';
const CLOSED =
  'Its branch isn’t open to people who give, so it can’t be shown.';
const NOTHING: ReturnType<typeof refusedBy> = { fields: {}, form: '' };

export function useNewPurpose({
  organisation,
  branches,
  fixedBranch,
  onAdded,
  onFull,
  busy,
  setBusy,
}: Busy &
  Pick<AddCategoryProps, 'branches' | 'fixedBranch' | 'onAdded'> & {
    organisation: GivingOrganisationDetail;
    onFull: () => void;
  }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTyped, setSlugTyped] = useState(false);
  const [icon, setIcon] = useState<GivingIcon>('heart');
  const [branchId, setBranchId] = useState(fixedBranch?.id ?? '');
  const [told, setTold] = useState(NOTHING);
  /** Where it could show, besides everywhere. */
  const places = (branches ?? []).filter((branch) => !branch.closed);
  const at: GivingBranchRow | undefined =
    fixedBranch ?? places.find((branch) => branch.id === branchId);
  const add = async () => {
    if (busy) return;
    setBusy(true);
    setTold(NOTHING);
    const result = await addGivingCategory(organisation.id, {
      name,
      slug,
      icon,
      ...(branchId ? { branchId } : {}),
    });
    setBusy(false);
    if (result.ok) return onAdded(result.data);
    if (result.code === 'GIVING_CATEGORY_LIMIT') return onFull();
    const next = refusedBy(result, {
      name: NAME,
      // Empty with the name: that is said once, beside the name.
      ...(slug || slugTyped || name.trim() ? { slug: ADDRESS } : {}),
      branchId: 'That branch isn’t open, so nothing can be added to it.',
    });
    setTold(
      // One branch, or none to choose: there is no field to say it beside.
      next.fields['branchId'] && !places.length
        ? { fields: {}, form: next.fields['branchId'] }
        : next,
    );
  };
  return {
    name,
    setName: (next: string) => {
      setName(next);
      if (!slugTyped) setSlug(suggestSlug(next, 30));
    },
    slug,
    setSlug: (next: string) => {
      setSlugTyped(true);
      setSlug(next.toLowerCase());
    },
    /** What comes before the end of its link. */
    before: at ? at.slug : organisation.slug,
    icon,
    setIcon,
    branchId,
    setBranchId,
    places,
    told,
    add,
  };
}

export function usePurposeForm({
  organisationId,
  category,
  slugEditable,
  onSaved,
  busy,
  setBusy,
}: Busy &
  Pick<
    CategoryRowProps,
    'organisationId' | 'category' | 'slugEditable' | 'onSaved'
  >) {
  const [name, setName] = useState(category.name);
  const [slug, setSlug] = useState(category.slug);
  const [icon, setIcon] = useState(category.icon);
  const [showIt, setShowIt] = useState(!category.hidden);
  const [told, setTold] = useState(NOTHING);
  /** Whether it saved. */
  const save = async (): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setTold(NOTHING);
    const result = await updateGivingCategory(organisationId, category.id, {
      name,
      icon,
      ...(showIt === category.hidden ? { hidden: !showIt } : {}),
      ...(slugEditable && slug !== category.slug ? { slug } : {}),
    });
    setBusy(false);
    if (result.ok) {
      onSaved(result.data);
      return true;
    }
    const next = refusedBy(result, {
      name: NAME,
      slug: ADDRESS,
      branchId: CLOSED,
    });
    setTold(
      next.fields['branchId'] ||
        (category.branchId && result.code === 'GIVING_PRO_REQUIRED')
        ? { fields: {}, form: CLOSED }
        : next,
    );
    return false;
  };
  return {
    name,
    setName,
    slug,
    setSlug: (next: string) => setSlug(next.toLowerCase()),
    icon,
    setIcon,
    showIt,
    setShowIt,
    told,
    save,
    changed:
      name !== category.name ||
      slug !== category.slug ||
      icon !== category.icon ||
      showIt === category.hidden,
  };
}

type Line = Pick<
  CategoryRowProps,
  'organisationId' | 'category' | 'onGone' | 'onArchived'
>;
/** Takes a purpose off the page: one with gifts is put away, so its records stay. Why not, or nothing. */
export async function removePurpose({
  organisationId,
  category,
  onGone,
  onArchived,
}: Line): Promise<string | undefined> {
  const result = await deleteGivingCategory(organisationId, category.id);
  if (result.ok) {
    onGone();
    return undefined;
  }
  if (result.code !== 'GIVING_CATEGORY_HAS_GIFTS') return whyRefused(result);
  const kept = await archiveGivingCategory(organisationId, category.id);
  if (!kept.ok) return whyRefused(kept);
  onArchived({ ...category, archived: true });
  return undefined;
}
/** Deletes one that was put away, which works only while it never had a gift. */
export async function erasePurpose({
  organisationId,
  category,
  onGone,
}: Line): Promise<{ refused: string } | { said: string }> {
  const result = await deleteGivingCategory(organisationId, category.id);
  if (result.ok) onGone();
  else if (result.code !== 'GIVING_CATEGORY_HAS_GIFTS')
    return { refused: whyRefused(result) };
  return {
    said: result.ok ? 'Deleted' : 'It has gifts, so it stays in your records',
  };
}
