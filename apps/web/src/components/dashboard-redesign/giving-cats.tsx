'use client';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  GIVING_ICONS,
  type GivingBranchRow,
  type GivingCategoryRow,
  type GivingIcon,
  type GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce, GIVING_FREE_CATEGORY_LIMIT } from '@tipme/domain';
import {
  useGivingCategories,
  type AddCategoryProps,
  type CategoryRowProps,
} from '@/app/dashboard/giving/sections/use-giving-categories';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import { suggestSlug } from '@/lib/business/setup-form';
import {
  addGivingCategory,
  archiveGivingCategory,
  deleteGivingCategory,
  updateGivingCategory,
} from '@/lib/giving/setup-api';
import {
  purposeNote,
  purposesLine,
  refusedBy,
  whyRefused,
} from '@/lib/redesign-giving-lists';
import { AddressField, Ask, FAILED } from './business-parts';
import {
  Full,
  ListWait,
  Paused,
  Picture,
  useLanding,
  useReadAgain,
} from './giving-list-parts';
import {
  Field,
  Main,
  Problem,
  Quiet,
  SetSheet,
  Switch,
} from './settings-parts';

type Say = (words: string) => void;
type Open =
  | { kind: 'add' }
  | { kind: 'full' }
  | { kind: 'edit' | 'remove' | 'delete'; id: string };

const { icons: PICTURES } = GIVING_COPY.setup.categories;
const NAME = 'Enter a name, up to 40 characters.';
const CLOSED =
  'Its branch isn’t open to people who give, so it can’t be shown.';
const ADDRESS = 'Use up to 30 small letters, numbers and hyphens.';

/**
 * What people give to (batch 10, approved 27 Dec 2026): the purposes in the order givers see them.
 * Its reads and who may change which one are today's own.
 */
export function GivingCats({
  organisation,
  shown,
  say,
}: {
  organisation: GivingOrganisationDetail;
  shown: boolean;
  say: Say;
}) {
  const base = useId();
  const list = useGivingCategories(organisation, { keep: true });
  const online = useOnline();
  const [open, setOpen] = useState<Open | null>(null);
  const [ordering, setOrdering] = useState(false);
  const [problem, setProblem] = useState('');
  const { place, land } = useLanding<HTMLButtonElement>();
  useReadAgain(shown, list.retry);
  // Out of sight, a sheet would show nothing and still take every tap.
  if (open && !shown) setOpen(null);

  // A moved line takes its button with it: the focus goes back to it, or to the other one at an end.
  const [moved, setMoved] = useState<{ id: string; way: -1 | 1 } | null>(null);
  const moving = useRef(false);
  useEffect(() => {
    if (!moved) return;
    const button = (way: number) =>
      document.getElementById(
        `${base}${moved.id}${way}`,
      ) as HTMLButtonElement | null;
    const same = button(moved.way);
    (same?.disabled ? button(-moved.way) : same)?.focus();
  }, [moved, base]);

  if (!list.rows)
    return (
      <ListWait
        failed={list.rows === null}
        label="Loading what people give to"
        onRetry={list.retry}
      />
    );
  const { branchAdmin, own, showing } = list;
  const paused = organisation.status === 'suspended';
  // A branch admin's own branch has to be open to people who give.
  const closedOff =
    branchAdmin && (!branchesInForce(organisation) || !own || own.closed);
  const mayAdd = list.canAdd && !paused && !closedOff;
  const lines = list
    .rowProps(list.live)
    // A branch admin can't change the organisation's own, so a hidden one is nothing to them.
    .filter(({ editable, category }) => editable || !category.hidden);
  const movable = lines.filter(({ editable }) => editable);
  const reordering = ordering && !paused && movable.length > 1;
  const old = list.rowProps(list.archived).filter(({ editable }) => editable);
  const close = () => setOpen(null);
  const chosen =
    open && 'id' in open
      ? [...lines, ...old].find(({ category }) => category.id === open.id)
      : undefined;

  /** Read again after each change: an earlier read, still on its way, would put the old list back. */
  const changed = (words: string) => {
    setProblem('');
    list.retry();
    say(words);
  };
  const move = async (line: CategoryRowProps, way: -1 | 1) => {
    if (moving.current) return;
    moving.current = true;
    setProblem('');
    const { tone } = await line.onMove(way);
    moving.current = false;
    if (tone === 'error') return setProblem(FAILED);
    setMoved({ id: line.category.id, way });
    changed('Saved');
  };
  const gone = (words: string) => {
    close();
    changed(words);
    land();
  };
  const remove = async ({ category, onGone, onArchived }: CategoryRowProps) => {
    const result = await deleteGivingCategory(organisation.id, category.id);
    if (result.ok) onGone();
    else if (result.code !== 'GIVING_CATEGORY_HAS_GIFTS')
      return whyRefused(result);
    else {
      const kept = await archiveGivingCategory(organisation.id, category.id);
      if (!kept.ok) return whyRefused(kept);
      onArchived({ ...category, archived: true });
    }
    gone('Removed');
  };
  const erase = async ({ category, onGone }: CategoryRowProps) => {
    const result = await deleteGivingCategory(organisation.id, category.id);
    if (result.ok) onGone();
    else if (result.code !== 'GIVING_CATEGORY_HAS_GIFTS')
      return whyRefused(result);
    gone(result.ok ? 'Deleted' : 'It has gifts, so it stays in your records');
  };

  const row = (line: CategoryRowProps) => {
    const { category, editable, branchName, first, last } = line;
    const { id, name, icon } = category;
    // Under "Only at Yaba" there is no need to say it again.
    const note = purposeNote(category, branchAdmin ? null : branchName);
    const inside = (
      <>
        <Picture icon={icon} />
        <span className="dr-row__words">
          <b>{name}</b>
          {note && !reordering && <small>{note}</small>}
        </span>
      </>
    );
    if (editable && reordering)
      return (
        <div key={id} className="dr-row">
          {inside}
          {([-1, 1] as const).map((way) => (
            <button
              key={way}
              id={`${base}${id}${way}`}
              type="button"
              className="dps-icon dr-purpose__move"
              data-way={way < 0 ? 'up' : 'down'}
              aria-label={`Move ${name} ${way < 0 ? 'up' : 'down'}`}
              disabled={way < 0 ? first : last}
              onClick={() => void move(line, way)}
            >
              <NavIcon name="chev" />
            </button>
          ))}
        </div>
      );
    return editable && !paused ? (
      <button
        key={id}
        type="button"
        className="dr-row dr-row--go"
        onClick={() => setOpen({ kind: 'edit', id })}
      >
        {inside}
        <NavIcon name="chev" />
      </button>
    ) : (
      <div key={id} className="dr-row">
        {inside}
      </div>
    );
  };
  const mine = `Only at ${own?.name ?? 'your branch'}`;
  const every = branchAdmin ? lines.filter(({ editable }) => !editable) : lines;

  return (
    <div className="dr-setcol">
      {paused ? (
        <Paused what="change this" name={organisation.name} />
      ) : (
        <div className="dr-biz__acts">
          {mayAdd && (
            <button
              ref={place}
              type="button"
              className="dr-btn dr-btn--white"
              disabled={!online}
              onClick={() =>
                setOpen({
                  kind:
                    organisation.plan === 'free' &&
                    showing >= GIVING_FREE_CATEGORY_LIMIT
                      ? 'full'
                      : 'add',
                })
              }
            >
              <NavIcon name="plus" />
              Add a purpose
            </button>
          )}
          {movable.length > 1 && (
            <button
              type="button"
              className="dr-btn dr-biz__print"
              onClick={() => {
                setProblem('');
                setOrdering(!ordering);
              }}
            >
              {reordering ? 'Done' : 'Reorder'}
            </button>
          )}
        </div>
      )}
      <p className="dr-biz__cap">
        {purposesLine({ ...organisation, showing, at: own?.name })}
      </p>
      <Problem text={problem} />
      {branchAdmin && movable.length > 0 && (
        <section className="dr-panel dr-setlist" aria-label={mine}>
          <h2>{mine}</h2>
          {movable.map(row)}
        </section>
      )}
      {every.length > 0 && (
        <section
          className="dr-panel dr-setlist"
          aria-label={branchAdmin ? 'At every branch' : 'Purposes'}
        >
          {branchAdmin && <h2>At every branch</h2>}
          {every.map(row)}
        </section>
      )}
      {branchAdmin && (
        <p className="dr-biz__cap">
          The owner and HQ admins look after these.
          {closedOff &&
            ' Your branch isn’t open to people who give, so you can’t add a purpose now.'}
        </p>
      )}
      {lines.length === 0 && (
        <section className="dr-card">
          <p className="dr-lead">Nothing to give to yet</p>
          <p className="dr-quiet">Add a purpose so people can choose it.</p>
        </section>
      )}
      {old.length > 0 && (
        <section className="dr-panel" aria-label="Not used any more">
          <h2>Not used any more</h2>
          <ul className="dr-setlinks">
            {old.map(({ category: { id, name } }) => (
              <li key={id}>
                <span>
                  <b>{name}</b>
                  <small>Any gifts to it are still in your records</small>
                </span>
                {!paused && (
                  <button
                    type="button"
                    className="dr-btn dr-btn--quiet dr-btn--small"
                    onClick={() => setOpen({ kind: 'delete', id })}
                  >
                    Delete<span className="sr-only"> {name}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {open?.kind === 'full' && (
        <Full
          role={organisation.role}
          title={`Giving Free shows ${GIVING_FREE_CATEGORY_LIMIT}`}
          onClose={close}
        >
          Hide or remove one first, or get Giving Pro to show as many as you
          like.
        </Full>
      )}
      {open?.kind === 'add' && (
        <AddSheet
          {...list.addProps}
          organisation={organisation}
          onClose={close}
          onFull={() => setOpen({ kind: 'full' })}
          onAdded={(added) => {
            list.addProps.onAdded(added);
            close();
            changed('Added');
          }}
        />
      )}
      {open?.kind === 'edit' && chosen && (
        <EditSheet
          key={open.id}
          {...chosen}
          slugOf={organisation.slug}
          onClose={close}
          onRemove={() => setOpen({ kind: 'remove', id: open.id })}
          onSaved={(saved) => {
            chosen.onSaved(saved);
            close();
            changed('Saved');
          }}
        />
      )}
      {open?.kind === 'remove' && chosen && (
        <Ask
          title={`Remove ${chosen.category.name}?`}
          words="People stop seeing it, and you can’t bring it back. Any gifts to it stay in your records. To bring it back later, hide it instead."
          yes="Remove it"
          no="Keep it"
          run={() => remove(chosen)}
          onClose={close}
        />
      )}
      {open?.kind === 'delete' && chosen && (
        <Ask
          title={`Delete ${chosen.category.name}?`}
          words="This works only if it never had a gift. You can’t undo it."
          yes="Delete it"
          no="Keep it"
          run={() => erase(chosen)}
          onClose={close}
        />
      )}
    </div>
  );
}

function Pictures({
  value,
  onChange,
}: {
  value: GivingIcon;
  onChange: (icon: GivingIcon) => void;
}) {
  const name = useId();
  return (
    <fieldset className="dr-purpose__pics">
      <legend className="dr-field">Picture</legend>
      {GIVING_ICONS.map((icon) => (
        <label key={icon} title={PICTURES[icon]}>
          <input
            type="radio"
            name={name}
            checked={icon === value}
            onChange={() => onChange(icon)}
          />
          <Picture icon={icon} />
          <span className="sr-only">{PICTURES[icon]}</span>
        </label>
      ))}
    </fieldset>
  );
}

type Told = ReturnType<typeof refusedBy>;
const NOTHING: Told = { fields: {}, form: '' };

function AddSheet({
  organisation,
  branches,
  fixedBranch,
  onAdded,
  onFull,
  onClose,
}: Pick<AddCategoryProps, 'branches' | 'fixedBranch' | 'onAdded'> & {
  organisation: GivingOrganisationDetail;
  onFull: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTyped, setSlugTyped] = useState(false);
  const [icon, setIcon] = useState<GivingIcon>('heart');
  const [branchId, setBranchId] = useState(fixedBranch?.id ?? '');
  const [told, setTold] = useState(NOTHING);
  const [busy, setBusy] = useState(false);
  const places = (branches ?? []).filter((branch) => !branch.closed);
  const at: GivingBranchRow | undefined =
    fixedBranch ?? places.find((branch) => branch.id === branchId);
  const add = async (event: FormEvent) => {
    event.preventDefault();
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
  return (
    <SetSheet title="Add a purpose" busy={busy} onClose={onClose}>
      <form noValidate onSubmit={(event) => void add(event)}>
        <Field
          label="Name"
          value={name}
          maxLength={40}
          autoComplete="off"
          placeholder="School fees"
          error={told.fields['name']}
          onChange={(event) => {
            setName(event.target.value);
            if (!slugTyped) setSlug(suggestSlug(event.target.value, 30));
          }}
        />
        <AddressField
          label="Address"
          before={`…/${at ? at.slug : organisation.slug}/`}
          value={slug}
          maxLength={30}
          hint={
            organisation.status === 'pending'
              ? 'You can change it until TipMe verifies you.'
              : 'It can’t change later, so printed codes keep working.'
          }
          error={told.fields['slug']}
          onChange={(event) => {
            setSlugTyped(true);
            setSlug(event.target.value.toLowerCase());
          }}
        />
        <Pictures value={icon} onChange={setIcon} />
        {fixedBranch ? (
          <p className="dr-hint">It shows only at {fixedBranch.name}.</p>
        ) : (
          places.length > 0 && (
            <>
              <label className="dr-field" htmlFor={`${id}-where`}>
                Where it shows
              </label>
              <select
                id={`${id}-where`}
                className="dr-input"
                value={branchId}
                aria-invalid={told.fields['branchId'] ? true : undefined}
                aria-describedby={`${id}-where-problem`}
                onChange={(event) => setBranchId(event.target.value)}
              >
                <option value="">Everywhere</option>
                {places.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    Only at {branch.name}
                  </option>
                ))}
              </select>
              <Problem
                id={`${id}-where-problem`}
                text={told.fields['branchId']}
              />
            </>
          )
        )}
        <Problem text={told.form} />
        <Main busy={busy}>Add it</Main>
      </form>
    </SetSheet>
  );
}

function EditSheet({
  organisationId,
  category,
  branchName,
  slugEditable,
  slugOf,
  onSaved,
  onRemove,
  onClose,
}: Pick<
  CategoryRowProps,
  'organisationId' | 'category' | 'branchName' | 'slugEditable'
> & {
  slugOf: string;
  onSaved: (row: GivingCategoryRow) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(category.name);
  const [slug, setSlug] = useState(category.slug);
  const [icon, setIcon] = useState(category.icon);
  const [showIt, setShowIt] = useState(!category.hidden);
  const [told, setTold] = useState(NOTHING);
  const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setTold(NOTHING);
    const result = await updateGivingCategory(organisationId, category.id, {
      name,
      icon,
      ...(showIt === category.hidden ? { hidden: !showIt } : {}),
      ...(slugEditable && slug !== category.slug ? { slug } : {}),
    });
    setBusy(false);
    if (result.ok) return onSaved(result.data);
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
  };
  return (
    <SetSheet title={category.name} busy={busy} onClose={onClose}>
      {branchName && <p className="dr-soft">Only at {branchName}</p>}
      <form noValidate onSubmit={(event) => void save(event)}>
        <Field
          label="Name"
          value={name}
          maxLength={40}
          autoComplete="off"
          error={told.fields['name']}
          onChange={(event) => setName(event.target.value)}
        />
        {slugEditable && (
          <AddressField
            label="Address"
            before={`…/${slugOf}/`}
            value={slug}
            maxLength={30}
            hint="You can change it until TipMe verifies you."
            error={told.fields['slug']}
            onChange={(event) => setSlug(event.target.value.toLowerCase())}
          />
        )}
        <Pictures value={icon} onChange={setIcon} />
        <Switch
          title="Show it to people"
          small={showIt ? undefined : 'Hidden. Its link opens your main page.'}
          on={showIt}
          onChange={setShowIt}
        />
        <Problem text={told.form} />
        <Main busy={busy}>Save</Main>
      </form>
      <Quiet disabled={busy} onClick={onRemove}>
        Remove it
      </Quiet>
    </SetSheet>
  );
}
