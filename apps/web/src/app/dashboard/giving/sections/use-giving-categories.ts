'use client';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type {
  GivingBranchRow,
  GivingCategoryRow,
  GivingIcon,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce } from '@tipme/domain';
import type { RowMenuItem } from '@/components/dashboard/row-menu';
import { suggestSlug } from '@/lib/business/setup-form';
import {
  addGivingCategory,
  archiveGivingCategory,
  deleteGivingCategory,
  listGivingBranches,
  listGivingCategories,
  refusalOf,
  reorderGivingCategories,
  updateGivingCategory,
} from '@/lib/giving/setup-api';

// Categories' state and actions (spec §6.3), shared by today's section and the poster Categories
// (the Giving board's G16), moved out of categories.tsx unchanged: the reads, who may change which
// row, the five More actions (Up, Down, Hide/Show, Archive, Delete), the confirm step, where focus
// goes after a row leaves, and adding one.

const COPY = GIVING_COPY.setup;
const WORDS = COPY.categories;
const FIELDS = {
  name: COPY.fields.categoryName,
  slug: COPY.fields.pathSlug,
  branchId: COPY.fields.branch,
};

export type CategoryLine = { tone: 'error' | 'status'; text: string };
const quiet: CategoryLine = { tone: 'status', text: '' };
/** Where keyboard focus goes once a row is archived or deleted: a row's key, or the Add form's Name. */
type FocusTarget = { id: string; key: 'more' | 'remove' } | 'add' | null;

export type CategoryRowProps = {
  organisationId: string;
  category: GivingCategoryRow;
  branchName: string | null;
  editable: boolean;
  slugEditable: boolean;
  first: boolean;
  last: boolean;
  onMove: (direction: -1 | 1) => Promise<CategoryLine>;
  onSaved: (row: GivingCategoryRow) => void;
  onArchived: (row: GivingCategoryRow) => void;
  onGone: () => void;
  /** Set when this row's key is to take focus (after another row's delete, or its own archive). */
  focusKey: 'more' | 'remove' | null;
  onFocused: () => void;
};

/** What a row says under its name: Hidden and where it shows, else its address. */
export const categoryNote = (
  category: GivingCategoryRow,
  branchName: string | null,
) =>
  [
    category.hidden ? WORDS.hidden : null,
    branchName ? WORDS.branchOnly(branchName) : null,
  ]
    .filter(Boolean)
    .join(' · ') || `/${category.slug}`;

/** One category's row: editing, the More menu's five items, the confirm step and focus. */
export function useCategoryRow({
  organisationId,
  category,
  first,
  last,
  slugEditable,
  onMove,
  onSaved,
  onArchived,
  onGone,
  focusKey,
  onFocused,
}: CategoryRowProps) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const [draft, setDraft] = useState({
    name: category.name,
    slug: category.slug,
    icon: category.icon,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<CategoryLine>(quiet);
  const [busy, setBusy] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const removeKey = useRef<HTMLButtonElement>(null);
  // Set when a More action starts: the button is disabled while it runs, so focus is put back after.
  const refocusMore = useRef(false);
  const confirmBox = useRef<HTMLDivElement>(null);
  const backToMore = useRef(false);
  // The confirmation opens on its Yes key; Cancel hands focus back to the key that opened it: the
  // More button, or the Delete button on an archived row (which has no menu).
  useEffect(() => {
    if (confirm) {
      confirmBox.current?.querySelector<HTMLElement>('button')?.focus();
    } else if (backToMore.current) {
      backToMore.current = false;
      (more.current ?? removeKey.current)?.focus();
    }
  }, [confirm]);
  // After a More action finishes, keyboard focus returns to the row's More button.
  useEffect(() => {
    if (!busy && refocusMore.current) {
      refocusMore.current = false;
      more.current?.focus();
    }
  }, [busy]);
  // Archive and Delete take the row away from under focus: the section says where it goes next.
  useEffect(() => {
    if (!focusKey) return;
    (focusKey === 'more' ? more.current : removeKey.current)?.focus();
    onFocused();
  }, [focusKey, onFocused]);

  const act = async (work: () => Promise<CategoryLine | null>) => {
    setBusy(true);
    setLine(quiet);
    const next = await work();
    setBusy(false);
    if (next) setLine(next);
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void act(async () => {
      setErrors({});
      const result = await updateGivingCategory(organisationId, category.id, {
        name: draft.name,
        icon: draft.icon,
        ...(slugEditable && draft.slug !== category.slug
          ? { slug: draft.slug }
          : {}),
      });
      if (result.ok) {
        onSaved(result.data);
        setEditing(false);
        return { tone: 'status', text: COPY.saved };
      }
      const told = refusalOf(result, FIELDS);
      setErrors(told.fields);
      return told.form ? { tone: 'error', text: told.form } : null;
    });
  };
  const toggleHidden = () =>
    void act(async () => {
      const result = await updateGivingCategory(organisationId, category.id, {
        hidden: !category.hidden,
      });
      if (result.ok) {
        onSaved(result.data);
        return { tone: 'status', text: COPY.saved };
      }
      return { tone: 'error', text: refusalOf(result).form };
    });
  const finish = (kind: 'archive' | 'delete') =>
    void act(async () => {
      const result =
        kind === 'archive'
          ? await archiveGivingCategory(organisationId, category.id)
          : await deleteGivingCategory(organisationId, category.id);
      setConfirm(null);
      if (result.ok) {
        if (kind === 'archive') onArchived({ ...category, archived: true });
        else onGone();
        return null;
      }
      return { tone: 'error', text: refusalOf(result).form };
    });
  /** The More menu: today's five items, in today's order. */
  const menuItems: RowMenuItem[] = [
    {
      id: 'up',
      label: WORDS.up,
      disabled: first,
      onSelect: () => {
        refocusMore.current = true;
        void act(() => onMove(-1));
      },
    },
    {
      id: 'down',
      label: WORDS.down,
      disabled: last,
      onSelect: () => {
        refocusMore.current = true;
        void act(() => onMove(1));
      },
    },
    {
      id: 'hidden',
      label: category.hidden ? WORDS.show : WORDS.hide,
      onSelect: () => {
        refocusMore.current = true;
        toggleHidden();
      },
    },
    {
      id: 'archive',
      label: WORDS.archive,
      onSelect: () => setConfirm('archive'),
    },
    {
      id: 'remove',
      label: WORDS.remove,
      onSelect: () => setConfirm('delete'),
    },
  ];
  /** Cancel on the confirmation: focus goes back to the key that opened it. */
  const cancelConfirm = () => {
    backToMore.current = true;
    setConfirm(null);
  };
  /** Cancel on the edit form: the draft goes back to the row as saved. */
  const cancelEdit = () => {
    setEditing(false);
    setErrors({});
    setDraft({
      name: category.name,
      slug: category.slug,
      icon: category.icon,
    });
  };

  return {
    id,
    editing,
    setEditing,
    confirm,
    setConfirm,
    draft,
    setDraft,
    errors,
    line,
    busy,
    more,
    removeKey,
    confirmBox,
    save,
    finish,
    menuItems,
    cancelConfirm,
    cancelEdit,
  };
}

export type AddCategoryProps = {
  organisationId: string;
  /** The branches it may be added at; null when branches aren't in force. */
  branches: GivingBranchRow[] | null;
  /** A branch admin adds only at their own branch. */
  fixedBranch: GivingBranchRow | null;
  host: string;
  slugOf: string;
  onAdded: (row: GivingCategoryRow) => void;
  /** Set when the last row of a list was deleted: focus lands on Name. */
  focusName: boolean;
  onFocused: () => void;
};

/** Adding a category at the end: organisation-wide, or (branches in force) at one branch. */
export function useAddCategory({
  organisationId,
  branches,
  fixedBranch,
  host,
  slugOf,
  onAdded,
  focusName,
  onFocused,
}: AddCategoryProps) {
  const id = useId();
  useEffect(() => {
    if (!focusName) return;
    document.getElementById(`${id}-name`)?.focus();
    onFocused();
  }, [focusName, onFocused, id]);
  const empty = {
    name: '',
    slug: '',
    icon: 'heart' as GivingIcon,
    branchId: fixedBranch?.id ?? '',
  };
  const [draft, setDraft] = useState(empty);
  const [slugTyped, setSlugTyped] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<CategoryLine>(quiet);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setLine(quiet);
    const result = await addGivingCategory(organisationId, {
      name: draft.name,
      slug: draft.slug,
      icon: draft.icon,
      ...(draft.branchId ? { branchId: draft.branchId } : {}),
    });
    setBusy(false);
    if (result.ok) {
      onAdded(result.data);
      setDraft(empty);
      setSlugTyped(false);
      setLine({ tone: 'status', text: WORDS.added(result.data.name) });
      return;
    }
    const told = refusalOf(result, FIELDS);
    setErrors(told.fields);
    if (told.form) setLine({ tone: 'error', text: told.form });
  };
  const open = (branches ?? []).filter((branch) => !branch.closed);
  const at = open.find((branch) => branch.id === draft.branchId);
  /** The name suggests the address until the address is typed. */
  const setName = (name: string) =>
    setDraft((d) => ({
      ...d,
      name,
      ...(slugTyped ? {} : { slug: suggestSlug(name, 30) }),
    }));
  const setSlug = (slug: string) => {
    setSlugTyped(true);
    setDraft((d) => ({ ...d, slug: slug.toLowerCase() }));
  };
  const path = `${host}/give/${slugOf}${at ? `/${at.slug}` : ''}/${draft.slug || 'category'}`;
  return {
    id,
    draft,
    setDraft,
    setName,
    setSlug,
    errors,
    line,
    busy,
    submit,
    open,
    path,
  };
}

/**
 * The section: the reads (categories and branches), who may change which row, the count, the
 * swap with the nearest movable row, and where focus goes when a row leaves.
 */
export function useGivingCategories(
  organisation: GivingOrganisationDetail,
  /**
   * The redesign reads again behind what is shown: a later read that fails leaves it there, and a
   * first one needs the branches too, or none would be told as fact.
   */
  { keep = false } = {},
) {
  const [rows, setRows] = useState<GivingCategoryRow[] | null | undefined>(
    undefined,
  );
  const [branches, setBranches] = useState<GivingBranchRow[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [focus, setFocus] = useState<FocusTarget>(null);
  const focused = useCallback(() => setFocus(null), []);
  useEffect(() => {
    let live = true;
    void Promise.all([
      listGivingCategories(organisation.id),
      listGivingBranches(organisation.id),
    ]).then(([categories, branchList]) => {
      if (!live) return;
      if (keep && !(categories.ok && branchList.ok))
        return setRows((shown) => shown ?? null);
      setRows(categories.ok ? categories.data : null);
      setBranches(branchList.ok ? branchList.data : []);
    });
    return () => {
      live = false;
    };
  }, [organisation.id, attempt, keep]);
  const host = typeof window === 'undefined' ? '' : window.location.host;

  const branchAdmin = organisation.role === 'branch_admin';
  const own = branchAdmin ? (branches[0] ?? null) : null;
  const inForce = branchesInForce(organisation);
  const branchName = (branchId?: string) =>
    branchId
      ? (branches.find((branch) => branch.id === branchId)?.name ?? null)
      : null;
  const editable = (row: GivingCategoryRow) =>
    branchAdmin ? Boolean(own && row.branchId === own.id) : true;
  const live = (rows ?? []).filter((row) => !row.archived);
  const archived = (rows ?? []).filter((row) => row.archived);
  const showing = live.filter((row) => !row.hidden).length;
  const pending = organisation.status === 'pending';
  const canAdd = !branchAdmin || Boolean(own);

  const replace = (row: GivingCategoryRow) =>
    setRows((current) =>
      (current ?? []).map((entry) => (entry.id === row.id ? row : entry)),
    );
  /** Swaps with the nearest row this admin may also move (the API swaps the places they hold). */
  const move = async (row: GivingCategoryRow, direction: -1 | 1) => {
    const movable = live.filter(editable);
    const at = movable.findIndex((entry) => entry.id === row.id);
    const other = movable[at + direction];
    if (!other) return quiet;
    const result = await reorderGivingCategories(organisation.id, [
      ...(direction < 0 ? [row.id, other.id] : [other.id, row.id]),
    ]);
    if (!result.ok)
      return { tone: 'error', text: refusalOf(result).form } as CategoryLine;
    setRows((current) => {
      const next = [...(current ?? [])];
      const a = next.findIndex((entry) => entry.id === row.id);
      const b = next.findIndex((entry) => entry.id === other.id);
      [next[a], next[b]] = [next[b]!, next[a]!];
      return next;
    });
    return quiet;
  };

  /** A deleted row hands focus to the next row's key, else the one before, else Add's Name. */
  const gone = (of: GivingCategoryRow[], row: GivingCategoryRow) => {
    const keyed = of.filter(editable);
    const at = keyed.findIndex((entry) => entry.id === row.id);
    const next = keyed[at + 1] ?? keyed[at - 1];
    if (next) setFocus({ id: next.id, key: next.archived ? 'remove' : 'more' });
    else setFocus(canAdd ? 'add' : null);
    setRows((current) => (current ?? []).filter((e) => e.id !== row.id));
  };

  /** Each row's props in a list (live or archived): today's wiring, for either view's row. */
  const rowProps = (of: GivingCategoryRow[]) => {
    const movable = of.filter(editable);
    return of.map((row): CategoryRowProps => ({
      organisationId: organisation.id,
      category: row,
      branchName: branchName(row.branchId),
      editable: editable(row),
      slugEditable: pending,
      first: movable[0]?.id === row.id,
      last: movable[movable.length - 1]?.id === row.id,
      onMove: (direction) => move(row, direction),
      onSaved: replace,
      onArchived: (archivedRow) => {
        replace(archivedRow);
        setFocus({ id: archivedRow.id, key: 'remove' });
      },
      onGone: () => gone(of, row),
      focusKey:
        focus !== null && focus !== 'add' && focus.id === row.id
          ? focus.key
          : null,
      onFocused: focused,
    }));
  };

  /** The Add form's props: at a branch only where branches are in force. */
  const addProps: AddCategoryProps = {
    organisationId: organisation.id,
    branches: inForce && !branchAdmin ? branches : null,
    fixedBranch: own,
    host,
    slugOf: organisation.slug,
    onAdded: (row) => setRows((current) => [...(current ?? []), row]),
    focusName: focus === 'add',
    onFocused: focused,
  };

  return {
    rows,
    retry: () => setAttempt((n) => n + 1),
    branchAdmin,
    own,
    live,
    archived,
    showing,
    canAdd,
    rowProps,
    addProps,
  };
}
