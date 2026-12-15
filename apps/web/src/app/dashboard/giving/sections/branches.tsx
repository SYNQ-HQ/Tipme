'use client';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Skeleton, StateLine } from '@tipme/ui';
import type { SectionProps } from '../giving-shell';
import {
  useBranchRow,
  useGivingBranches,
  type BranchRowProps,
} from './use-giving-branches';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.branches;

function BranchFields({
  id,
  draft,
  errors,
  slugEditable,
  hint,
  onChange,
}: {
  id: string;
  draft: { name: string; slug: string; city: string };
  errors: Record<string, string>;
  slugEditable: boolean;
  hint: string;
  onChange: (key: 'name' | 'slug' | 'city', value: string) => void;
}) {
  return (
    <>
      <InputField
        id={`${id}-name`}
        label={WORDS.name}
        value={draft.name}
        maxLength={60}
        required
        error={errors['name']}
        onChange={(event) => onChange('name', event.target.value)}
      />
      {slugEditable && (
        <InputField
          id={`${id}-slug`}
          label={WORDS.slug}
          value={draft.slug}
          maxLength={30}
          required
          autoCapitalize="none"
          spellCheck={false}
          hint={hint}
          error={errors['slug']}
          onChange={(event) =>
            onChange('slug', event.target.value.toLowerCase())
          }
        />
      )}
      <InputField
        id={`${id}-city`}
        label={WORDS.city}
        value={draft.city}
        maxLength={60}
        required
        autoComplete="address-level2"
        error={errors['city']}
        onChange={(event) => onChange('city', event.target.value)}
      />
    </>
  );
}

/** One branch's row. Its state and actions are useBranchRow(), shared with the poster Branches. */
function BranchRow(props: BranchRowProps) {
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
  return (
    <li className="business-location" data-testid="giving-branch">
      <span className="business-location__text">
        <strong>{branch.name}</strong>
        <span className="tm-hint">
          {branch.city}
          {branch.closed ? ` · ${WORDS.closed}` : ` · ${path}`}
        </span>
      </span>
      {!branch.closed && !editing && !confirm && (
        <div className="business-location__keys">
          <Button
            variant="secondary"
            aria-label={WORDS.editLabel(branch.name)}
            onClick={() => setEditing(true)}
          >
            {WORDS.edit}
          </Button>
          <Button
            variant="quiet"
            aria-label={WORDS.closeLabel(branch.name)}
            onClick={() => setConfirm(true)}
          >
            {WORDS.close}
          </Button>
        </div>
      )}
      {confirm && (
        <div className="business-location__confirm">
          <p>{WORDS.closeConfirm(branch.name)}</p>
          <div className="business-location__keys">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void close()}
            >
              {WORDS.confirm}
            </Button>
            <Button variant="quiet" onClick={() => setConfirm(false)}>
              {COPY.cancel}
            </Button>
          </div>
        </div>
      )}
      {editing && (
        <form
          className="business-location__form"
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
          <div className="business-location__keys">
            <Button type="submit" variant="secondary" disabled={busy}>
              {busy ? COPY.saving : WORDS.save}
            </Button>
            <Button variant="quiet" onClick={() => setEditing(false)}>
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
 * Branches (spec §6.4, Pro): off by default, so a small organisation never sees them. On Free it
 * says what they are and that they're part of Giving Pro. On Pro: turn them on or off (off keeps
 * every branch and branch admin), add, rename and close. Adding needs Pro, not branches on, so a
 * branch can be prepared before givers see it. Its state and actions are useGivingBranches(),
 * shared with the poster Branches.
 */
export function BranchesSection({ organisation, onChange }: SectionProps) {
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

  if (!pro) return <p className="tm-hint">{WORDS.proOnly}</p>;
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

  return (
    <div className="business-locations">
      <p className="tm-hint">
        {organisation.branchesOn ? WORDS.onLead : WORDS.offLead}
      </p>
      <div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void toggle()}
        >
          {organisation.branchesOn ? WORDS.turnOff : WORDS.turnOn}
        </Button>
      </div>
      {rows.length === 0 ? (
        <p>{WORDS.empty}</p>
      ) : (
        <ul className="business-locations__list" role="list">
          {rows.map((branch) => (
            <BranchRow key={branch.id} {...rowProps(branch)} />
          ))}
        </ul>
      )}
      <form
        className="business-location__form giving-add"
        noValidate
        aria-labelledby={`${id}-title`}
        onSubmit={(event) => void add(event)}
      >
        <h3 id={`${id}-title`}>{WORDS.addTitle}</h3>
        <BranchFields
          id={id}
          draft={draft}
          errors={errors}
          slugEditable
          hint={pathOf(draft.slug)}
          onChange={changeDraft}
        />
        <div className="business-details__send">
          <Button type="submit" variant="secondary" disabled={busy}>
            {busy ? COPY.saving : WORDS.add}
          </Button>
          <StateLine tone={line.tone}>{line.text}</StateLine>
        </div>
      </form>
    </div>
  );
}
