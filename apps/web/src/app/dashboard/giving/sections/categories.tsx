'use client';
import {
  GIVING_ICONS,
  type GivingCategoryRow,
  type GivingIcon,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Skeleton, StateLine } from '@tipme/ui';
import { RowMenu } from '@/components/dashboard/row-menu';
import { CategoryIcon } from '@/components/giving/category-grid';
import type { SectionProps } from '../giving-shell';
import {
  categoryNote,
  useAddCategory,
  useCategoryRow,
  useGivingCategories,
  type AddCategoryProps,
  type CategoryRowProps,
} from './use-giving-categories';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.categories;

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

/**
 * One category's row: its name and icon, its tags, and what this admin may do with it. Its state and
 * actions are useCategoryRow(), shared with the poster Categories.
 */
function CategoryRow(props: CategoryRowProps) {
  const { category, branchName, editable, slugEditable } = props;
  const {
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
  } = useCategoryRow(props);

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
          <span className="tm-hint">{categoryNote(category, branchName)}</span>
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
            items={menuItems}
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
            <Button variant="quiet" disabled={busy} onClick={cancelConfirm}>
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
            <Button variant="quiet" disabled={busy} onClick={cancelEdit}>
              {COPY.cancel}
            </Button>
          </div>
        </form>
      )}
      <StateLine tone={line.tone}>{line.text}</StateLine>
    </li>
  );
}

/**
 * Adding a category at the end: organisation-wide, or (branches in force) at one branch. Its state
 * and action are useAddCategory(), shared with the poster Categories.
 */
function AddCategory(props: AddCategoryProps) {
  const { fixedBranch } = props;
  const {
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
  } = useAddCategory(props);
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
        onChange={(event) => setName(event.target.value)}
      />
      <InputField
        id={`${id}-slug`}
        label={WORDS.slug}
        value={draft.slug}
        maxLength={30}
        required
        autoCapitalize="none"
        spellCheck={false}
        hint={WORDS.slugHint(path)}
        error={errors['slug']}
        onChange={(event) => setSlug(event.target.value)}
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
 * branch's categories and sees the organisation's, read only. Its reads and wiring are
 * useGivingCategories(), shared with the poster Categories.
 */
export function CategoriesSection({ organisation }: SectionProps) {
  const {
    rows,
    retry,
    branchAdmin,
    own,
    live,
    archived,
    showing,
    canAdd,
    rowProps,
    addProps,
  } = useGivingCategories(organisation);

  if (rows === undefined) return <Skeleton label={COPY.loading} />;
  if (rows === null)
    return (
      <div className="business-locations">
        <StateLine tone="error">{COPY.loadFailed}</StateLine>
        <Button variant="secondary" onClick={retry}>
          {COPY.tryAgain}
        </Button>
      </div>
    );

  const list = (of: GivingCategoryRow[]) => (
    <ul className="business-locations__list giving-categories" role="list">
      {rowProps(of).map((props) => (
        <CategoryRow key={props.category.id} {...props} />
      ))}
    </ul>
  );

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
      {canAdd && <AddCategory {...addProps} />}
    </div>
  );
}
