'use client';
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { GivingBranchRow } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { suggestSlug } from '@/lib/business/setup-form';
import {
  addGivingBranch,
  closeGivingBranch,
  listGivingBranches,
  refusalOf,
  setGivingBranchesOn,
  updateGivingBranch,
} from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';

// Branches' state and actions (spec §6.4, Pro), shared by today's section and the poster Branches
// (the Giving board's G17), moved out of branches.tsx unchanged: the Pro-only read, turning them on
// or off, adding, renaming and closing, and the done lines ("{name} added.", "{name} closed.",
// "Saved.").

const COPY = GIVING_COPY.setup;
const WORDS = COPY.branches;
const FIELDS = {
  name: COPY.fields.branchName,
  slug: COPY.fields.pathSlug,
  city: COPY.fields.city,
};
export type BranchLine = { tone: 'error' | 'status'; text: string };
const quiet: BranchLine = { tone: 'status', text: '' };
export type BranchDraft = { name: string; slug: string; city: string };

export type BranchRowProps = {
  organisationId: string;
  branch: GivingBranchRow;
  path: string;
  slugEditable: boolean;
  onSaved: (row: GivingBranchRow) => void;
};

/** One branch's row: renaming it, and closing it after a confirm step. */
export function useBranchRow({
  organisationId,
  branch,
  slugEditable,
  onSaved,
}: BranchRowProps) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [draft, setDraft] = useState<BranchDraft>({
    name: branch.name,
    slug: branch.slug,
    city: branch.city,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<BranchLine>(quiet);
  const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setLine(quiet);
    const result = await updateGivingBranch(organisationId, branch.id, {
      name: draft.name,
      city: draft.city,
      ...(slugEditable && draft.slug !== branch.slug
        ? { slug: draft.slug }
        : {}),
    });
    setBusy(false);
    if (result.ok) {
      onSaved(result.data);
      setEditing(false);
      setLine({ tone: 'status', text: COPY.saved });
      return;
    }
    const told = refusalOf(result, FIELDS);
    setErrors(told.fields);
    if (told.form) setLine({ tone: 'error', text: told.form });
  };
  const close = async () => {
    setBusy(true);
    const result = await closeGivingBranch(organisationId, branch.id);
    setBusy(false);
    setConfirm(false);
    if (result.ok) {
      onSaved({ ...branch, closed: true });
      setLine({ tone: 'status', text: WORDS.closedDone(branch.name) });
    } else setLine({ tone: 'error', text: refusalOf(result).form });
  };
  const change = (key: keyof BranchDraft, value: string) =>
    setDraft((d) => ({ ...d, [key]: value }));
  return {
    id,
    editing,
    setEditing,
    confirm,
    setConfirm,
    draft,
    change,
    errors,
    line,
    busy,
    save,
    close,
  };
}

/**
 * The section: the Pro-only read, the on/off switch (off keeps every branch and branch admin), and
 * the Add form (it needs Pro, not branches on, so a branch can be prepared before givers see it).
 */
export function useGivingBranches(
  { organisation, onChange }: SectionProps,
  /** The redesign reads again behind what is shown: a later read that fails leaves it there. */
  { keep = false } = {},
) {
  const id = useId();
  const [rows, setRows] = useState<GivingBranchRow[] | null | undefined>(
    undefined,
  );
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<BranchDraft>({
    name: '',
    slug: '',
    city: '',
  });
  const [slugTyped, setSlugTyped] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<BranchLine>(quiet);
  const [busy, setBusy] = useState(false);
  const pro = organisation.plan === 'pro';
  useEffect(() => {
    if (!pro) return;
    let live = true;
    void listGivingBranches(organisation.id).then((result) => {
      if (live)
        setRows((shown) =>
          result.ok ? result.data : keep ? (shown ?? null) : null,
        );
    });
    return () => {
      live = false;
    };
  }, [organisation.id, pro, attempt, keep]);
  const host = typeof window === 'undefined' ? '' : window.location.host;
  const pathOf = (slug: string) =>
    `${host}/give/${organisation.slug}/${slug || 'branch'}`;

  const toggle = async () => {
    setBusy(true);
    setLine(quiet);
    const result = await setGivingBranchesOn(
      organisation.id,
      !organisation.branchesOn,
    );
    setBusy(false);
    if (result.ok) onChange(result.data);
    else setLine({ tone: 'error', text: refusalOf(result).form });
  };
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setLine(quiet);
    const result = await addGivingBranch(organisation.id, draft);
    setBusy(false);
    if (result.ok) {
      setRows((current) => [...(current ?? []), result.data]);
      setDraft({ name: '', slug: '', city: '' });
      setSlugTyped(false);
      setLine({ tone: 'status', text: WORDS.added(result.data.name) });
      return;
    }
    const told = refusalOf(result, FIELDS);
    setErrors(told.fields);
    if (told.form) setLine({ tone: 'error', text: told.form });
  };
  /** The Add form's fields: the name suggests the address until the address is typed. */
  const changeDraft = (key: keyof BranchDraft, value: string) => {
    if (key === 'slug') setSlugTyped(true);
    setDraft((d) => ({
      ...d,
      [key]: value,
      ...(key === 'name' && !slugTyped ? { slug: suggestSlug(value, 30) } : {}),
    }));
  };
  /** Each row's props: today's wiring, for either view's row. */
  const rowProps = (branch: GivingBranchRow): BranchRowProps => ({
    organisationId: organisation.id,
    branch,
    path: pathOf(branch.slug),
    slugEditable: organisation.status === 'pending',
    onSaved: (row) =>
      setRows((current) =>
        (current ?? []).map((e) => (e.id === row.id ? row : e)),
      ),
  });

  return {
    id,
    pro,
    rows,
    retry: () => setAttempt((n) => n + 1),
    draft,
    changeDraft,
    errors,
    line,
    busy,
    pathOf,
    toggle,
    add,
    rowProps,
  };
}
