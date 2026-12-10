'use client';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  GIVING_ICONS,
  type GivingBranchRow,
  type GivingCategoryRow,
  type GivingIcon,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce } from '@tipme/domain';
import { Button, InputField, Skeleton, StateLine } from '@tipme/ui';
import { RowMenu } from '@/components/dashboard/row-menu';
import { CategoryIcon } from '@/components/giving/category-grid';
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
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.categories;
const FIELDS = {
  name: COPY.fields.categoryName,
  slug: COPY.fields.pathSlug,
  branchId: COPY.fields.branch,
};

type Line = { tone: 'error' | 'status'; text: string };
const quiet: Line = { tone: 'status', text: '' };
/** Where keyboard focus goes once a row is archived or deleted: a row's key, or the Add form's Name. */
type FocusTarget = { id: string; key: 'more' | 'remove' } | 'add' | null;

function IconSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: GivingIcon;
  onChange: (icon: GivingIcon) => void;
}) {
  return (
    <div className="tm-field">
      <label htmlFor={id}>{WORDS.icon}</label>
      <select
        id={id}
        className="tm-input"
        value={value}
        onChange={(event) => onChange(event.target.value as GivingIcon)}
      >
        {GIVING_ICONS.map((icon) => (
          <option key={icon} value={icon}>
            {WORDS.icons[icon]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** One category's row: its name and icon, its tags, and what this admin may do with it. */
function CategoryRow({
  organisationId,
  category,
  branchName,
  editable,
  slugEditable,
  first,
  last,
  onMove,
  onSaved,
  onArchived,
  onGone,
  focusKey,
  onFocused,
}: {
  organisationId: string;
  category: GivingCategoryRow;
  branchName: string | null;
  editable: boolean;
  slugEditable: boolean;
  first: boolean;
  last: boolean;
  onMove: (direction: -1 | 1) => Promise<Line>;
  onSaved: (row: GivingCategoryRow) => void;
  onArchived: (row: GivingCategoryRow) => void;
  onGone: () => void;
  /** Set when this row's key is to take focus (after another row's delete, or its own archive). */
  focusKey: 'more' | 'remove' | null;
  onFocused: () => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const [draft, setDraft] = useState({
    name: category.name,
    slug: category.slug,
    icon: category.icon,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<Line>(quiet);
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

  const act = async (work: () => Promise<Line | null>) => {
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

  return (
    <li
      className="business-location giving-category"
      data-testid="giving-category"
    >
      <div className="giving-category__who">
        <span className="giving-category__icon">
          <CategoryIcon icon={category.icon} />
        </span>
        <span className="business-location__text">
          <strong>{category.name}</strong>
          <span className="tm-hint">
            {[
              category.hidden ? WORDS.hidden : null,
              branchName ? WORDS.branchOnly(branchName) : null,
            ]
              .filter(Boolean)
              .join(' · ') || `/${category.slug}`}
          </span>
        </span>
      </div>
      {editable && !category.archived && !editing && !confirm && (
        <div className="business-location__keys">
          <Button
            variant="secondary"
            aria-label={WORDS.editLabel(category.name)}
            disabled={busy}
            onClick={() => setEditing(true)}
          >
            {WORDS.edit}
          </Button>
          <RowMenu
            text={WORDS.more}
            label={WORDS.moreLabel(category.name)}
            disabled={busy}
            buttonRef={more}
            items={[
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
            ]}
          />
        </div>
      )}
      {editable && category.archived && !confirm && (
        <div className="business-location__keys">
          <Button
            variant="quiet"
            ref={removeKey}
            aria-label={WORDS.removeLabel(category.name)}
            disabled={busy}
            onClick={() => setConfirm('delete')}
          >
            {WORDS.remove}
          </Button>
        </div>
      )}
      {confirm && (
        <div
          ref={confirmBox}
          className="business-location__confirm"
          role="group"
          aria-label={
            confirm === 'archive'
              ? WORDS.archiveLabel(category.name)
              : WORDS.removeLabel(category.name)
          }
        >
          <p>
            {confirm === 'archive'
              ? WORDS.archiveConfirm(category.name)
              : WORDS.removeConfirm(category.name)}
          </p>
          <div className="business-location__keys">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => finish(confirm)}
            >
              {WORDS.confirm}
            </Button>
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => {
                backToMore.current = true;
                setConfirm(null);
              }}
            >
              {COPY.cancel}
            </Button>
          </div>
        </div>
      )}
      {editing && (
        <form
          className="business-location__form"
          noValidate
          onSubmit={save}
          aria-label={WORDS.editLabel(category.name)}
        >
          <InputField
            id={`${id}-name`}
            label={WORDS.name}
            value={draft.name}
            maxLength={40}
            required
            error={errors['name']}
            onChange={(event) =>
              setDraft((d) => ({ ...d, name: event.target.value }))
            }
          />
          {slugEditable && (
            <InputField
              id={`${id}-slug`}
              label={WORDS.slug}
              value={draft.slug}
              maxLength={30}
              autoCapitalize="none"
              spellCheck={false}
              error={errors['slug']}
              onChange={(event) =>
                setDraft((d) => ({
                  ...d,
                  slug: event.target.value.toLowerCase(),
                }))
              }
            />
          )}
          <IconSelect
            id={`${id}-icon`}
            value={draft.icon}
            onChange={(icon) => setDraft((d) => ({ ...d, icon }))}
          />
          <div className="business-location__keys">
            <Button type="submit" variant="secondary" disabled={busy}>
              {busy ? COPY.saving : WORDS.save}
            </Button>
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setErrors({});
                setDraft({
                  name: category.name,
                  slug: category.slug,
                  icon: category.icon,
                });
              }}
            >
              {COPY.cancel}
            </Button>
          </div>
        </form>
      )}
      <StateLine tone={line.tone}>{line.text}</StateLine>
    </li>
  );
}

/** Adding a category at the end: organisation-wide, or (branches in force) at one branch. */
function AddCategory({
  organisationId,
  branches,
  fixedBranch,
  host,
  slugOf,
  onAdded,
  focusName,
  onFocused,
}: {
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
}) {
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
  const [line, setLine] = useState<Line>(quiet);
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
  return (
    <form
      className="business-location__form giving-add"
      noValidate
      onSubmit={(event) => void submit(event)}
      aria-labelledby={`${id}-title`}
    >
      <h3 id={`${id}-title`}>{WORDS.addTitle}</h3>
      <InputField
        id={`${id}-name`}
        label={WORDS.name}
        value={draft.name}
        maxLength={40}
        required
        error={errors['name']}
        onChange={(event) => {
          const name = event.target.value;
          setDraft((d) => ({
            ...d,
            name,
            ...(slugTyped ? {} : { slug: suggestSlug(name, 30) }),
          }));
        }}
      />
      <InputField
        id={`${id}-slug`}
        label={WORDS.slug}
        value={draft.slug}
        maxLength={30}
        required
        autoCapitalize="none"
        spellCheck={false}
        hint={WORDS.slugHint(
          `${host}/give/${slugOf}${at ? `/${at.slug}` : ''}/${draft.slug || 'category'}`,
        )}
        error={errors['slug']}
        onChange={(event) => {
          setSlugTyped(true);
          setDraft((d) => ({ ...d, slug: event.target.value.toLowerCase() }));
        }}
      />
      <IconSelect
        id={`${id}-icon`}
        value={draft.icon}
        onChange={(icon) => setDraft((d) => ({ ...d, icon }))}
      />
      {!fixedBranch && open.length > 0 && (
        <div className="tm-field">
          <label htmlFor={`${id}-where`}>{WORDS.where}</label>
          <select
            id={`${id}-where`}
            className="tm-input"
            value={draft.branchId}
            aria-invalid={Boolean(errors['branchId'])}
            onChange={(event) =>
              setDraft((d) => ({ ...d, branchId: event.target.value }))
            }
          >
            <option value="">{WORDS.everywhere}</option>
            {open.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {WORDS.atBranch(branch.name)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="business-details__send">
        <Button type="submit" variant="secondary" disabled={busy}>
          {busy ? COPY.saving : WORDS.add}
        </Button>
        <StateLine tone={line.tone}>{line.text}</StateLine>
      </div>
    </form>
  );
}

/**
 * Categories (spec §6.3): rename, change the icon, reorder, hide, archive or delete (only one with
 * no gifts), and add. Free shows up to 6 (the API's GIVING_CATEGORY_LIMIT words say what to do).
 * Branches in force: a category can show only at one branch. A branch admin manages only their own
 * branch's categories and sees the organisation's, read only.
 */
export function CategoriesSection({ organisation }: SectionProps) {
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
      setRows(categories.ok ? categories.data : null);
      setBranches(branchList.ok ? branchList.data : []);
    });
    return () => {
      live = false;
    };
  }, [organisation.id, attempt]);
  const host = typeof window === 'undefined' ? '' : window.location.host;

  if (rows === undefined) return <Skeleton label={COPY.loading} />;
  if (rows === null)
    return (
      <div className="business-locations">
        <StateLine tone="error">{COPY.loadFailed}</StateLine>
        <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
          {COPY.tryAgain}
        </Button>
      </div>
    );

  const branchAdmin = organisation.role === 'branch_admin';
  const own = branchAdmin ? (branches[0] ?? null) : null;
  const inForce = branchesInForce(organisation);
  const branchName = (branchId?: string) =>
    branchId
      ? (branches.find((branch) => branch.id === branchId)?.name ?? null)
      : null;
  const editable = (row: GivingCategoryRow) =>
    branchAdmin ? Boolean(own && row.branchId === own.id) : true;
  const live = rows.filter((row) => !row.archived);
  const archived = rows.filter((row) => row.archived);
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
      return { tone: 'error', text: refusalOf(result).form } as Line;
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

  const list = (of: GivingCategoryRow[]) => {
    const movable = of.filter(editable);
    return (
      <ul className="business-locations__list giving-categories" role="list">
        {of.map((row) => (
          <CategoryRow
            key={row.id}
            organisationId={organisation.id}
            category={row}
            branchName={branchName(row.branchId)}
            editable={editable(row)}
            slugEditable={pending}
            first={movable[0]?.id === row.id}
            last={movable[movable.length - 1]?.id === row.id}
            onMove={(direction) => move(row, direction)}
            onSaved={replace}
            onArchived={(archivedRow) => {
              replace(archivedRow);
              setFocus({ id: archivedRow.id, key: 'remove' });
            }}
            onGone={() => gone(of, row)}
            focusKey={
              focus !== null && focus !== 'add' && focus.id === row.id
                ? focus.key
                : null
            }
            onFocused={focused}
          />
        ))}
      </ul>
    );
  };

  return (
    <div className="business-locations giving-categories-section">
      <p className="tm-hint">{own ? WORDS.branchLead(own.name) : WORDS.lead}</p>
      {!branchAdmin && (
        <p className="tm-hint" data-testid="giving-category-count">
          {organisation.plan === 'pro'
            ? WORDS.countPro(String(showing))
            : WORDS.count(String(showing))}
        </p>
      )}
      {list(live)}
      {archived.length > 0 && (
        <>
          <h3>{WORDS.archivedTitle}</h3>
          {list(archived)}
        </>
      )}
      {canAdd && (
        <AddCategory
          organisationId={organisation.id}
          branches={inForce && !branchAdmin ? branches : null}
          fixedBranch={own}
          host={host}
          slugOf={organisation.slug}
          onAdded={(row) => setRows((current) => [...(current ?? []), row])}
          focusName={focus === 'add'}
          onFocused={focused}
        />
      )}
    </div>
  );
}
