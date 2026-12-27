'use client';
import { useState, type FormEvent } from 'react';
import type { GivingBranchRow } from '@tipme/contracts';
import type { SectionProps } from '@/app/dashboard/giving/giving-shell';
import { useGivingBranches } from '@/app/dashboard/giving/sections/use-giving-branches';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import { suggestSlug } from '@/lib/business/setup-form';
import {
  addGivingBranch,
  closeGivingBranch,
  setGivingBranchesOn,
  updateGivingBranch,
} from '@/lib/giving/setup-api';
import { refusedBy, whyRefused } from '@/lib/redesign-giving-lists';
import { AddressField, Ask } from './business-parts';
import {
  ListWait,
  Paused,
  useLanding,
  useReadAgain,
  WithPro,
} from './giving-list-parts';
import { Pair } from './parts';
import {
  Field,
  Main,
  Problem,
  Quiet,
  SetRow,
  SetSheet,
  Switch,
} from './settings-parts';

type Open =
  { kind: 'add' } | { kind: 'edit' | 'close'; branch: GivingBranchRow };

/**
 * Branches (batch 10, approved 27 Dec 2026): each with its own page and codes. Part of Giving Pro.
 * One can be added before people are asked to choose; turning that off keeps every branch.
 */
export function GivingBranches({
  organisation,
  onChange,
  shown,
  say,
}: SectionProps & { shown: boolean; say: (words: string) => void }) {
  const list = useGivingBranches({ organisation, onChange }, { keep: true });
  const online = useOnline();
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const { place, land } = useLanding<HTMLButtonElement>();
  useReadAgain(shown, list.retry);
  // Out of sight, a sheet would show nothing and still take every tap.
  if (open && !shown) setOpen(null);
  if (!list.pro)
    return (
      <WithPro role={organisation.role} title="Branches come with Giving Pro">
        Each branch gets its own page, its own codes, and someone to look after
        it.
      </WithPro>
    );
  if (!list.rows)
    return (
      <ListWait
        failed={list.rows === null}
        label="Loading your branches"
        onRetry={list.retry}
      />
    );
  const paused = organisation.status === 'suspended';
  const branches = list.rows.filter((branch) => !branch.closed);
  const closed = list.rows.filter((branch) => branch.closed);
  const close = () => setOpen(null);
  const turn = async (on: boolean) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await setGivingBranchesOn(organisation.id, on);
    setBusy(false);
    if (!result.ok) return setProblem(whyRefused(result));
    onChange(result.data);
    say('Saved');
  };
  return (
    <div className="dr-setcol">
      {paused ? (
        <Paused what="change branches" name={organisation.name} />
      ) : (
        <div className="dr-biz__acts">
          <button
            ref={place}
            type="button"
            className="dr-btn dr-btn--white"
            disabled={!online}
            onClick={() => setOpen({ kind: 'add' })}
          >
            <NavIcon name="plus" />
            Add a branch
          </button>
        </div>
      )}
      {list.rows.length === 0 ? (
        <section className="dr-card">
          <p className="dr-lead">No branches yet</p>
          <p className="dr-quiet">
            Add one and it gets its own page and codes.
          </p>
        </section>
      ) : (
        <section className="dr-panel dr-setlist">
          <Switch
            title="People choose a branch"
            small={
              organisation.branchesOn
                ? 'Each branch has its own page and codes'
                : 'Off. People see one page for the whole organisation, and your branches are kept'
            }
            on={organisation.branchesOn}
            disabled={paused}
            onChange={(on) => void turn(on)}
          />
          <Problem text={problem} />
        </section>
      )}
      {branches.length > 0 && (
        <section className="dr-panel dr-setlist" aria-label="Your branches">
          {branches.map((branch) =>
            paused ? (
              <div key={branch.id} className="dr-row">
                <span className="dr-row__words">
                  <b>{branch.name}</b>
                  <small>{branch.city}</small>
                </span>
              </div>
            ) : (
              <SetRow
                key={branch.id}
                title={branch.name}
                now={branch.city}
                onClick={() => setOpen({ kind: 'edit', branch })}
              />
            ),
          )}
        </section>
      )}
      {closed.length > 0 && (
        <section className="dr-panel" aria-label="Closed">
          <h2>Closed</h2>
          <ul className="dr-setlinks">
            {closed.map((branch) => (
              <li key={branch.id}>
                <span>
                  <b>{branch.name}</b>
                  <small>Its page and codes open your main page</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(open?.kind === 'add' || open?.kind === 'edit') && (
        <BranchSheet
          organisation={organisation}
          branch={open.kind === 'edit' ? open.branch : null}
          address={open.kind === 'edit' ? list.rowProps(open.branch).path : ''}
          onClose={close}
          onCloseIt={(branch) => setOpen({ kind: 'close', branch })}
          onSaved={(branch) => {
            if (open.kind === 'edit') list.rowProps(branch).onSaved(branch);
            // Read again: an earlier read, still on its way, would put the old list back.
            list.retry();
            close();
            say(open.kind === 'edit' ? 'Saved' : 'Added');
          }}
        />
      )}
      {open?.kind === 'close' && (
        <Ask
          title={`Close ${open.branch.name}?`}
          words="You can’t open it again. Its page and codes will open your main page, and its gifts stay in your records."
          yes="Close it"
          no="Keep it open"
          onClose={close}
          run={async () => {
            const { branch } = open;
            const result = await closeGivingBranch(organisation.id, branch.id);
            if (!result.ok) return whyRefused(result);
            list.rowProps(branch).onSaved({ ...branch, closed: true });
            list.retry();
            close();
            say(`${branch.name} is closed`);
            land();
          }}
        />
      )}
    </div>
  );
}

function BranchSheet({
  organisation,
  branch,
  address,
  onSaved,
  onCloseIt,
  onClose,
}: Pick<SectionProps, 'organisation'> & {
  /** Null: a new one. */
  branch: GivingBranchRow | null;
  /** Its page, once settled. */
  address: string;
  onSaved: (branch: GivingBranchRow) => void;
  onCloseIt: (branch: GivingBranchRow) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(branch?.name ?? '');
  const [city, setCity] = useState(branch?.city ?? '');
  const [slug, setSlug] = useState(branch?.slug ?? '');
  const [slugTyped, setSlugTyped] = useState(branch !== null);
  const [busy, setBusy] = useState(false);
  const [told, setTold] = useState<ReturnType<typeof refusedBy>>({
    fields: {},
    form: '',
  });
  const pending = organisation.status === 'pending';
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setTold({ fields: {}, form: '' });
    const result = branch
      ? await updateGivingBranch(organisation.id, branch.id, {
          name,
          city,
          ...(pending && slug !== branch.slug ? { slug } : {}),
        })
      : await addGivingBranch(organisation.id, { name, slug, city });
    setBusy(false);
    if (result.ok) return onSaved(result.data);
    setTold(
      refusedBy(result, {
        name: 'Enter a name, up to 60 characters.',
        city: 'Enter a city, up to 60 characters.',
        ...(slug || slugTyped || name.trim()
          ? { slug: 'Use up to 30 small letters, numbers and hyphens.' }
          : {}),
      }),
    );
  };
  return (
    <SetSheet
      title={branch ? branch.name : 'Add a branch'}
      busy={busy}
      onClose={onClose}
    >
      <form noValidate onSubmit={(event) => void save(event)}>
        <Field
          label="Name"
          value={name}
          maxLength={60}
          autoComplete="off"
          placeholder="Yaba"
          error={told.fields['name']}
          onChange={(event) => {
            setName(event.target.value);
            if (!slugTyped) setSlug(suggestSlug(event.target.value, 30));
          }}
        />
        <Field
          label="City"
          value={city}
          maxLength={60}
          autoComplete="address-level2"
          placeholder="Lagos"
          error={told.fields['city']}
          onChange={(event) => setCity(event.target.value)}
        />
        {!branch || pending ? (
          <AddressField
            label="Address"
            before={`…/${organisation.slug}/`}
            value={slug}
            maxLength={30}
            hint={
              pending
                ? 'You can change it until TipMe verifies you.'
                : 'It can’t change later, so printed codes keep working.'
            }
            error={told.fields['slug']}
            onChange={(event) => {
              setSlugTyped(true);
              setSlug(event.target.value.toLowerCase());
            }}
          />
        ) : (
          <dl>
            <Pair label="Address">{address}</Pair>
          </dl>
        )}
        <Problem text={told.form} />
        <Main busy={busy}>{branch ? 'Save' : 'Add it'}</Main>
      </form>
      {branch && (
        <Quiet disabled={busy} onClick={() => onCloseIt(branch)}>
          Close this branch
        </Quiet>
      )}
    </SetSheet>
  );
}
