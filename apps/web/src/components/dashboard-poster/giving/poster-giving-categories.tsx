'use client';
import { useRef } from 'react';
import {
  GIVING_ICONS,
  type GivingCategoryRow,
  type GivingIcon,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import {
  categoryNote,
  useAddCategory,
  useCategoryRow,
  useGivingCategories,
  type AddCategoryProps,
  type CategoryRowProps,
} from '@/app/dashboard/giving/sections/use-giving-categories';
import { RowMenu } from '@/components/dashboard/row-menu';
import { CategoryIcon } from '@/components/giving/category-grid';
import { categoriesSay, confirmTone } from '@/lib/poster-giving-categories';
import {
  ConfirmSlip,
  Failed,
  Field,
  ListBody,
  Say,
  Status,
  useFocusBack,
} from './poster-giving-list-parts';

// The poster Categories (the Giving board's G16, 15 Dec 2026), the body of its row under the Giving
// home's "Set up.", L1 calm on the base scene: the list with each icon, the row's Edit and More
// (today's five items: Up, Down, Hide/Show, Archive, Delete), the confirm slips, Archived, and Add a
// category. Presentation only: the reads, who may change which row, the moves, the confirm step,
// where focus goes and every refusal (the Free limit among them) are today's
// (useGivingCategories, useCategoryRow, useAddCategory). Styles: .dpglist and .dpgcat.

const COPY = GIVING_COPY.setup;
const WORDS = COPY.categories;

function IconField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: GivingIcon;
  onChange: (icon: GivingIcon) => void;
}) {
  return (
    <Field id={id} label={WORDS.icon}>
      {(control) => (
        <select
          {...control}
          value={value}
          onChange={(event) => onChange(event.target.value as GivingIcon)}
        >
          {GIVING_ICONS.map((icon) => (
            <option key={icon} value={icon}>
              {WORDS.icons[icon]}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** One row (board .row): the icon, the name and its note, Edit and More, or Delete when archived. */
function Row(props: CategoryRowProps) {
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
  const editKey = useRef<HTMLButtonElement>(null);
  useFocusBack(editing, editKey);
  return (
    <li className="dpgcat-li" data-testid="giving-category">
      <div className="dpglist-row">
        {!category.archived && (
          <span className="dpgcat-ic">
            <CategoryIcon icon={category.icon} />
          </span>
        )}
        <span className="dpglist-txt">
          <b>{category.name}</b>
          <small>{categoryNote(category, branchName)}</small>
        </span>
        {editable && !category.archived && !editing && !confirm && (
          <span className="dpglist-keys">
            <button
              ref={editKey}
              type="button"
              className="dp-pill dpglist-sm dpglist-ghost"
              aria-label={WORDS.editLabel(category.name)}
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              {WORDS.edit}
            </button>
            <RowMenu
              text={WORDS.more}
              label={WORDS.moreLabel(category.name)}
              disabled={busy}
              buttonRef={more}
              items={menuItems}
            />
          </span>
        )}
        {editable && category.archived && !confirm && (
          <span className="dpglist-keys">
            <button
              ref={removeKey}
              type="button"
              className="dp-pill dpglist-sm dpglist-ghost"
              aria-label={WORDS.removeLabel(category.name)}
              disabled={busy}
              onClick={() => setConfirm('delete')}
            >
              {WORDS.remove}
            </button>
          </span>
        )}
      </div>
      {confirm && (
        <ConfirmSlip
          tone={confirmTone(confirm)}
          label={
            confirm === 'archive'
              ? WORDS.archiveLabel(category.name)
              : WORDS.removeLabel(category.name)
          }
          text={
            confirm === 'archive'
              ? WORDS.archiveConfirm(category.name)
              : WORDS.removeConfirm(category.name)
          }
          yes={WORDS.confirm}
          busy={busy}
          onYes={() => finish(confirm)}
          onCancel={cancelConfirm}
          boxRef={confirmBox}
        />
      )}
      {editing && (
        <form
          className="dpgt-form dpgcat-edit"
          noValidate
          onSubmit={save}
          aria-label={WORDS.editLabel(category.name)}
        >
          <Field id={`${id}-name`} label={WORDS.name} error={errors['name']}>
            {(control) => (
              <input
                {...control}
                value={draft.name}
                maxLength={40}
                required
                onChange={(event) =>
                  setDraft((d) => ({ ...d, name: event.target.value }))
                }
              />
            )}
          </Field>
          {/* The address changes only until TipMe has verified the organisation (today's rule). */}
          {slugEditable && (
            <Field id={`${id}-slug`} label={WORDS.slug} error={errors['slug']}>
              {(control) => (
                <input
                  {...control}
                  value={draft.slug}
                  maxLength={30}
                  autoCapitalize="none"
                  spellCheck={false}
                  onChange={(event) =>
                    setDraft((d) => ({
                      ...d,
                      slug: event.target.value.toLowerCase(),
                    }))
                  }
                />
              )}
            </Field>
          )}
          <IconField
            id={`${id}-icon`}
            value={draft.icon}
            onChange={(icon) => setDraft((d) => ({ ...d, icon }))}
          />
          <div className="dpglist-keys dpgt-full">
            <button
              type="submit"
              className="dp-pill dpglist-sm dpglist-pp"
              disabled={busy}
            >
              {busy ? COPY.saving : WORDS.save}
            </button>
            <button
              type="button"
              className="dp-pill dpglist-sm dpglist-ghost"
              disabled={busy}
              onClick={cancelEdit}
            >
              {COPY.cancel}
            </button>
          </div>
        </form>
      )}
      <Status line={line} />
    </li>
  );
}

/** Add a category (board card "Add a category"): Name, Address, Icon, and Shows where it may. */
function Add(props: AddCategoryProps) {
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
      className="dpglist-card dpglist-pad"
      noValidate
      onSubmit={(event) => void submit(event)}
      aria-labelledby={`${id}-title`}
    >
      <h3 id={`${id}-title`} className="dpglist-h3">
        {WORDS.addTitle}
      </h3>
      <div className="dpgt-form">
        <Field id={`${id}-name`} label={WORDS.name} error={errors['name']}>
          {(control) => (
            <input
              {...control}
              value={draft.name}
              maxLength={40}
              required
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <Field
          id={`${id}-slug`}
          label={WORDS.slug}
          hint={WORDS.slugHint(path)}
          error={errors['slug']}
        >
          {(control) => (
            <input
              {...control}
              value={draft.slug}
              maxLength={30}
              required
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => setSlug(event.target.value)}
            />
          )}
        </Field>
        <IconField
          id={`${id}-icon`}
          value={draft.icon}
          onChange={(icon) => setDraft((d) => ({ ...d, icon }))}
        />
        {!fixedBranch && open.length > 0 && (
          <Field id={`${id}-where`} label={WORDS.where}>
            {(control) => (
              <select
                {...control}
                aria-invalid={Boolean(errors['branchId'])}
                value={draft.branchId}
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
            )}
          </Field>
        )}
      </div>
      <div className="dpglist-send">
        <button
          type="submit"
          className="dp-pill dpglist-pill dpglist-ghost"
          disabled={busy}
        >
          {busy ? COPY.saving : WORDS.add}
        </button>
        <Status line={line} />
      </div>
    </form>
  );
}

export function PosterCategories({ organisation }: SectionHandles) {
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

  if (rows === undefined)
    return (
      <ListBody screen="dpgcat">
        <Skeleton label={COPY.loading} />
      </ListBody>
    );
  if (rows === null)
    return (
      <ListBody screen="dpgcat">
        <Failed onRetry={retry} />
      </ListBody>
    );

  const list = (of: GivingCategoryRow[]) => (
    <ul className="dpglist-list" role="list">
      {rowProps(of).map((props) => (
        <Row key={props.category.id} {...props} />
      ))}
    </ul>
  );

  return (
    <ListBody screen="dpgcat" testId="giving-poster-categories">
      <Say say={categoriesSay(own ? WORDS.branchLead(own.name) : WORDS.lead)} />
      {!branchAdmin && (
        <p className="dpglist-count" data-testid="giving-category-count">
          {organisation.plan === 'pro'
            ? WORDS.countPro(String(showing))
            : WORDS.count(String(showing))}
        </p>
      )}
      <div className="dpglist-card">{list(live)}</div>
      {archived.length > 0 && (
        <section
          className="dpglist-card"
          aria-labelledby={`${organisation.id}-archived`}
        >
          <h3 id={`${organisation.id}-archived`} className="dpglist-h3">
            {WORDS.archivedTitle}
          </h3>
          {list(archived)}
        </section>
      )}
      {canAdd && <Add {...addProps} />}
    </ListBody>
  );
}
