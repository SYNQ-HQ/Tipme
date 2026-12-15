'use client';
import { useRef } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import {
  useBranchRow,
  useGivingBranches,
  type BranchDraft,
  type BranchRowProps,
} from '@/app/dashboard/giving/sections/use-giving-branches';
import { branchesSay } from '@/lib/poster-giving-branches';
import { NavIcon } from '../nav-icons';
import {
  ConfirmSlip,
  Failed,
  Field,
  ListBody,
  Say,
  Status,
} from './poster-giving-list-parts';

// The poster Branches (the Giving board's G17, 15 Dec 2026), the body of its row under the Giving
// home's "Set up.", L1 calm on the base scene: on or off, the list, the close confirm, and Add a
// branch. Free is locked: Branches are part of Giving Pro. Presentation only: the Pro-only read,
// turning them on or off, adding, renaming, closing, every refusal and the done lines ("{name}
// added.", "{name} closed.", "Saved.") are today's (useGivingBranches, useBranchRow). Styles:
// .dpglist and .dpgbr.

const COPY = GIVING_COPY.setup;
const WORDS = COPY.branches;

/** A branch's fields: name, its address while it may change, and city (today's limits). */
function BranchFields({
  id,
  draft,
  errors,
  slugEditable,
  hint,
  onChange,
}: {
  id: string;
  draft: BranchDraft;
  errors: Record<string, string>;
  slugEditable: boolean;
  hint: string;
  onChange: (key: keyof BranchDraft, value: string) => void;
}) {
  return (
    <>
      <Field id={`${id}-name`} label={WORDS.name} error={errors['name']}>
        {(control) => (
          <input
            {...control}
            value={draft.name}
            maxLength={60}
            required
            onChange={(event) => onChange('name', event.target.value)}
          />
        )}
      </Field>
      {slugEditable && (
        <Field
          id={`${id}-slug`}
          label={WORDS.slug}
          hint={hint}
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
              onChange={(event) =>
                onChange('slug', event.target.value.toLowerCase())
              }
            />
          )}
        </Field>
      )}
      <Field id={`${id}-city`} label={WORDS.city} error={errors['city']}>
        {(control) => (
          <input
            {...control}
            value={draft.city}
            maxLength={60}
            required
            autoComplete="address-level2"
            onChange={(event) => onChange('city', event.target.value)}
          />
        )}
      </Field>
    </>
  );
}

/** One branch (board .row): its name, city and page, Edit and Close, or Closed. */
function Row(props: BranchRowProps) {
  const { branch, path, slugEditable } = props;
  const {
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
  } = useBranchRow(props);
  const closeKey = useRef<HTMLButtonElement>(null);
  const editKey = useRef<HTMLButtonElement>(null);
  return (
    <li className="dpgbr-li" data-testid="giving-branch">
      <div className="dpglist-row">
        <span className="dpglist-txt">
          <b>{branch.name}</b>
          <small>
            {branch.city}
            {branch.closed ? ` · ${WORDS.closed}` : ` · ${path}`}
          </small>
        </span>
        {!branch.closed && !editing && !confirm && (
          <span className="dpglist-keys">
            <button
              ref={editKey}
              type="button"
              className="dp-pill dpglist-sm dpglist-ghost"
              aria-label={WORDS.editLabel(branch.name)}
              onClick={() => setEditing(true)}
            >
              {WORDS.edit}
            </button>
            <button
              ref={closeKey}
              type="button"
              className="dp-pill dpglist-sm dpglist-bare"
              aria-label={WORDS.closeLabel(branch.name)}
              onClick={() => setConfirm(true)}
            >
              {WORDS.close}
            </button>
          </span>
        )}
      </div>
      {confirm && (
        <ConfirmSlip
          tone="error"
          label={WORDS.closeLabel(branch.name)}
          text={WORDS.closeConfirm(branch.name)}
          yes={WORDS.confirm}
          busy={busy}
          onYes={() => void close()}
          onCancel={() => setConfirm(false)}
          returnTo={closeKey}
        />
      )}
      {editing && (
        <form
          className="dpgt-form dpgbr-edit"
          noValidate
          aria-label={WORDS.editLabel(branch.name)}
          onSubmit={(event) => void save(event)}
        >
          <BranchFields
            id={id}
            draft={draft}
            errors={errors}
            slugEditable={slugEditable}
            hint={path}
            onChange={change}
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
              onClick={() => {
                setEditing(false);
                requestAnimationFrame(() => editKey.current?.focus());
              }}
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

export function PosterBranches({ organisation, onChange }: SectionHandles) {
  const {
    id,
    pro,
    rows,
    retry,
    draft,
    changeDraft,
    errors,
    line,
    busy,
    pathOf,
    toggle,
    add,
    rowProps,
  } = useGivingBranches({ organisation, onChange });

  // Giving Free: today's words, and the board's locked card (G17.6) with its Pro tag. The board's
  // card holds an example branch; nothing is read on Free, so it names what is locked instead.
  if (!pro)
    return (
      <ListBody screen="dpgbr" testId="giving-poster-branches">
        <Say say={branchesSay(WORDS.proOnly)} />
        <div className="dpglist-card dpgbr-lock" aria-hidden="true">
          <div className="dpglist-row">
            <span className="dpglist-txt">
              <b>
                {WORDS.addTitle}{' '}
                <span className="dpglist-pro">
                  <NavIcon name="lock" />
                  Pro
                </span>
              </b>
            </span>
          </div>
        </div>
      </ListBody>
    );
  if (rows === undefined)
    return (
      <ListBody screen="dpgbr">
        <Skeleton label={COPY.loading} />
      </ListBody>
    );
  if (rows === null)
    return (
      <ListBody screen="dpgbr">
        <Failed onRetry={retry} />
      </ListBody>
    );

  return (
    <ListBody screen="dpgbr" testId="giving-poster-branches">
      <Say
        say={branchesSay(
          organisation.branchesOn ? WORDS.onLead : WORDS.offLead,
        )}
      />
      <div className="dpglist-keys">
        <button
          type="button"
          className="dp-pill dpglist-pill dpglist-ghost"
          disabled={busy}
          onClick={() => void toggle()}
        >
          {organisation.branchesOn ? WORDS.turnOff : WORDS.turnOn}
        </button>
      </div>
      <div className="dpglist-card">
        {rows.length === 0 ? (
          <p className="dpglist-empty">{WORDS.empty}</p>
        ) : (
          <ul className="dpglist-list" role="list">
            {rows.map((branch) => (
              <Row key={branch.id} {...rowProps(branch)} />
            ))}
          </ul>
        )}
      </div>
      <form
        className="dpglist-card dpglist-pad"
        noValidate
        aria-labelledby={`${id}-title`}
        onSubmit={(event) => void add(event)}
      >
        <h3 id={`${id}-title`} className="dpglist-h3">
          {WORDS.addTitle}
        </h3>
        <div className="dpgt-form">
          <BranchFields
            id={id}
            draft={draft}
            errors={errors}
            slugEditable
            hint={pathOf(draft.slug)}
            onChange={changeDraft}
          />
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
    </ListBody>
  );
}
