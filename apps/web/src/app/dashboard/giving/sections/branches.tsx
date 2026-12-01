'use client';
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { GivingBranchRow } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Skeleton, StateLine } from '@tipme/ui';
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

const COPY = GIVING_COPY.setup;
const WORDS = COPY.branches;
const FIELDS = {
  name: COPY.fields.branchName,
  slug: COPY.fields.pathSlug,
  city: COPY.fields.city,
};
type Line = { tone: 'error' | 'status'; text: string };
const quiet: Line = { tone: 'status', text: '' };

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

function BranchRow({
  organisationId,
  branch,
  path,
  slugEditable,
  onSaved,
}: {
  organisationId: string;
  branch: GivingBranchRow;
  path: string;
  slugEditable: boolean;
  onSaved: (row: GivingBranchRow) => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [draft, setDraft] = useState({
    name: branch.name,
    slug: branch.slug,
    city: branch.city,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<Line>(quiet);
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
            onChange={(key, value) => setDraft((d) => ({ ...d, [key]: value }))}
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
 * branch can be prepared before givers see it.
 */
export function BranchesSection({ organisation, onChange }: SectionProps) {
  const id = useId();
  const [rows, setRows] = useState<GivingBranchRow[] | null | undefined>(
    undefined,
  );
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState({ name: '', slug: '', city: '' });
  const [slugTyped, setSlugTyped] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<Line>(quiet);
  const [busy, setBusy] = useState(false);
  const pro = organisation.plan === 'pro';
  useEffect(() => {
    if (!pro) return;
    let live = true;
    void listGivingBranches(organisation.id).then((result) => {
      if (live) setRows(result.ok ? result.data : null);
    });
    return () => {
      live = false;
    };
  }, [organisation.id, pro, attempt]);
  const host = typeof window === 'undefined' ? '' : window.location.host;
  const pathOf = (slug: string) =>
    `${host}/give/${organisation.slug}/${slug || 'branch'}`;

  if (!pro) return <p className="tm-hint">{WORDS.proOnly}</p>;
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
            <BranchRow
              key={branch.id}
              organisationId={organisation.id}
              branch={branch}
              path={pathOf(branch.slug)}
              slugEditable={organisation.status === 'pending'}
              onSaved={(row) =>
                setRows((current) =>
                  (current ?? []).map((e) => (e.id === row.id ? row : e)),
                )
              }
            />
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
          onChange={(key, value) => {
            if (key === 'slug') setSlugTyped(true);
            setDraft((d) => ({
              ...d,
              [key]: value,
              ...(key === 'name' && !slugTyped
                ? { slug: suggestSlug(value, 30) }
                : {}),
            }));
          }}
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
