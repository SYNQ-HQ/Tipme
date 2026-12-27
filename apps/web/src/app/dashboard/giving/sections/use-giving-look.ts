'use client';
import { useEffect, useId, useState } from 'react';
import {
  STUDIO_ACCENTS,
  STUDIO_STYLE_IDS,
  type GivingBranchRow,
  type GivingCategoryRow,
  type StudioCuratedAccentId,
  type StudioStyleId,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  listGivingBranches,
  listGivingCategories,
  refusalOf,
  updateGivingLook,
} from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_COPY.setup;
export const ACCENTS = Object.keys(STUDIO_ACCENTS) as StudioCuratedAccentId[];

/**
 * Look's reads, plan lock and save (spec §9a, ruling G-R11), shared by today's Look section and the
 * poster Look (the Giving board's G20), moved out of sections/look.tsx unchanged: the stored style
 * and accent (Classic on Free whatever is stored), the choice, the categories and branches the
 * preview draws, and Save look.
 */
export function useGivingLook(
  { organisation, onChange }: SectionProps,
  /** Kept while other parts are open, the redesign reads the preview's lists each time it is shown. */
  shown = true,
) {
  const id = useId();
  const pro = organisation.plan === 'pro';
  const stored = {
    style: (STUDIO_STYLE_IDS as readonly string[]).includes(
      organisation.studioStyle,
    )
      ? (organisation.studioStyle as StudioStyleId)
      : 'classic',
    accent: (ACCENTS as readonly string[]).includes(
      organisation.studioAccent ?? '',
    )
      ? (organisation.studioAccent as StudioCuratedAccentId)
      : null,
  };
  // Free reads Classic whatever is stored (a lapse keeps a Pro look for a renewal, Task 8).
  const current = pro ? stored : { style: 'classic' as const, accent: null };
  const [choice, setChoice] = useState<{
    style: StudioStyleId;
    accent: StudioCuratedAccentId | null;
  }>(current);
  const [categories, setCategories] = useState<GivingCategoryRow[]>([]);
  const [branches, setBranches] = useState<GivingBranchRow[]>([]);
  const [line, setLine] = useState<{ tone: 'error' | 'status'; text: string }>({
    tone: 'status',
    text: '',
  });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!shown) return;
    let live = true;
    void Promise.all([
      listGivingCategories(organisation.id),
      listGivingBranches(organisation.id),
    ]).then(([categoryList, branchList]) => {
      if (!live) return;
      if (categoryList.ok) setCategories(categoryList.data);
      if (branchList.ok) setBranches(branchList.data);
    });
    return () => {
      live = false;
    };
  }, [organisation.id, shown]);

  /** Answers whether it saved. */
  const save = async (): Promise<boolean> => {
    setBusy(true);
    setLine({ tone: 'status', text: '' });
    const result = await updateGivingLook(organisation.id, choice);
    setBusy(false);
    if (result.ok) {
      onChange(result.data);
      setLine({ tone: 'status', text: COPY.saved });
    } else setLine({ tone: 'error', text: refusalOf(result).form });
    return result.ok;
  };

  return {
    id,
    pro,
    current,
    choice,
    setChoice,
    categories,
    branches,
    line,
    busy,
    save,
    /** Nothing to save: the choice is what is stored (or busy saving). */
    unchanged:
      choice.style === current.style && choice.accent === current.accent,
  };
}
