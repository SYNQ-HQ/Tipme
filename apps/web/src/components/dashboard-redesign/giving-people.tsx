'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type {
  GivingAdminRow,
  GivingBranchRow,
  GivingInvitationRow,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import {
  branchesInForce,
  GIVING_FREE_ADMIN_LIMIT,
  GIVING_PRO_ADMIN_LIMIT,
} from '@tipme/domain';
import {
  useGivingAdmins,
  type InvitedRole,
} from '@/app/dashboard/giving/sections/use-giving-admins';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import { setAdminMayWithdraw } from '@/lib/giving/giving-settlement-api';
import {
  announceGivingRolesChanged,
  inviteGivingAdmin,
  removeGivingAdmin,
  revokeGivingInvitation,
} from '@/lib/giving/setup-api';
import { roleLine } from '@/lib/redesign-giving';
import {
  invitedLine,
  refusedBy,
  roleDoes,
  whoLine,
  whyRefused,
} from '@/lib/redesign-giving-lists';
import { Ask } from './business-parts';
import {
  Full,
  ListWait,
  Paused,
  useLanding,
  useReadAgain,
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
import { copyLink } from './toast';

type Say = (words: string) => void;
type Open =
  | { kind: 'invite' }
  | { kind: 'full' }
  | { kind: 'person' | 'remove'; person: GivingAdminRow }
  | { kind: 'cancel'; row: GivingInvitationRow };

/**
 * People (batch 10, approved 27 Dec 2026): who helps run it, by the name their page shows, and who
 * is asked to. Only the owner says who may withdraw.
 */
export function GivingPeople({
  organisation,
  shown,
  say,
}: {
  organisation: GivingOrganisationDetail;
  shown: boolean;
  say: Say;
}) {
  const router = useRouter();
  const list = useGivingAdmins(organisation, { keep: true });
  const online = useOnline();
  const [open, setOpen] = useState<Open | null>(null);
  const { place, land } = useLanding<HTMLButtonElement>();
  useReadAgain(shown, list.retry);
  // Out of sight, a sheet would show nothing and still take every tap.
  if (open && !shown) setOpen(null);
  /** Shown only once, so it waits here: for a return to this part, or an answer that came after. */
  const [link, setLink] = useState<string | null>(null);
  const { loaded, branchName, retry } = list;
  if (!loaded)
    return (
      <ListWait
        failed={loaded === null}
        label="Loading people"
        onRetry={retry}
      />
    );
  const { id, name, plan, role } = organisation;
  const paused = organisation.status === 'suspended';
  const inside = loaded.admins.filter((person) => !person.paused);
  const outside = loaded.admins.filter((person) => person.paused);
  const free = plan === 'free';
  // An open invitation holds its place until it is answered.
  const full =
    free &&
    inside.filter((person) => person.role !== 'owner').length +
      list.open.length >=
      GIVING_FREE_ADMIN_LIMIT;
  const close = () => setOpen(null);
  const gone = (words: string) => {
    close();
    say(words);
    retry();
    land();
  };
  const row = (person: GivingAdminRow) => {
    const title = `${person.name}${person.you ? ', you' : ''}`;
    const now = whoLine(person, branchName(person.branchId));
    return person.role === 'owner' ? (
      <div key={person.adminId} className="dr-row">
        <span className="dr-row__words">
          <b>{title}</b>
          <small>{now}</small>
        </span>
      </div>
    ) : (
      <SetRow
        key={person.adminId}
        title={title}
        now={now}
        onClick={() => setOpen({ kind: 'person', person })}
      />
    );
  };
  return (
    <div className="dr-setcol">
      {paused ? (
        // Nobody new, but anyone can still be stopped.
        <Paused what="invite people" name={name} />
      ) : (
        <div className="dr-biz__acts">
          <button
            ref={place}
            type="button"
            className="dr-btn dr-btn--white"
            disabled={!online}
            onClick={() => setOpen({ kind: full ? 'full' : 'invite' })}
          >
            <NavIcon name="plus" />
            Invite someone
          </button>
        </div>
      )}
      <section className="dr-panel dr-setlist" aria-label="Who runs it">
        {inside.map(row)}
      </section>
      {outside.length > 0 && (
        <>
          <section
            className="dr-panel dr-setlist"
            aria-label="Can’t get in now"
          >
            <h2>Can’t get in now</h2>
            {outside.map(row)}
          </section>
          <p className="dr-biz__cap">
            Giving Pro ended. They come back when you renew.
          </p>
        </>
      )}
      {list.open.length > 0 && (
        <section className="dr-panel" aria-label="Waiting to join">
          <h2>Waiting to join</h2>
          <ul className="dr-setlinks">
            {list.open.map((entry) => {
              const { who, words } = invitedLine(
                entry,
                branchName(entry.branchId),
              );
              return (
                <li key={entry.id}>
                  <span>
                    <b>{who}</b>
                    <small>{words}</small>
                  </span>
                  <button
                    type="button"
                    className="dr-btn dr-btn--quiet dr-btn--small"
                    onClick={() => setOpen({ kind: 'cancel', row: entry })}
                  >
                    Cancel
                    <span className="sr-only"> the invitation: {who}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {free && outside.length === 0 && (
        <p className="dr-biz__cap">
          Giving Free covers the owner and one HQ admin.
        </p>
      )}

      {open?.kind === 'full' && (
        <Full
          role={role}
          owner={inside.find((person) => person.role === 'owner')?.name}
          title="Giving Free covers one HQ admin"
          onClose={close}
        >
          Remove them or cancel an invitation first, or get Giving Pro for up to{' '}
          {GIVING_PRO_ADMIN_LIMIT} people.
        </Full>
      )}
      {open?.kind === 'invite' && (
        <InviteSheet
          organisation={organisation}
          roles={list.roles}
          branches={list.openBranches}
          onInvited={retry}
          onFull={() => {
            retry();
            setOpen({ kind: 'full' });
          }}
          onLink={(made) => {
            close();
            setLink(made);
          }}
          onClose={close}
        />
      )}
      {link && shown && (
        <LinkSheet link={link} name={name} onClose={() => setLink(null)} />
      )}
      {open?.kind === 'person' && (
        <Person
          organisation={organisation}
          person={open.person}
          branch={branchName(open.person.branchId)}
          onSaved={() => {
            say('Saved');
            retry();
          }}
          onRemove={() => setOpen({ kind: 'remove', person: open.person })}
          onClose={close}
        />
      )}
      {open?.kind === 'remove' && (
        <Ask
          title={
            open.person.you
              ? `Stop helping run ${name}?`
              : `Remove ${open.person.name}?`
          }
          words={
            open.person.you
              ? `You can’t open ${name} any more. This happens straight away. To come back, you need a new invitation.`
              : `They can’t open ${name} any more. This happens straight away.`
          }
          yes={open.person.you ? 'Stop helping' : 'Remove them'}
          no={open.person.you ? 'Stay' : 'Keep them'}
          onClose={close}
          run={async () => {
            const { adminId, you } = open.person;
            const result = await removeGivingAdmin(id, adminId);
            // 404: someone else had already removed them.
            if (!result.ok && result.status !== 404) return whyRefused(result);
            if (!you)
              return gone(result.ok ? 'Removed' : 'They aren’t here any more');
            close();
            announceGivingRolesChanged();
            router.push('/dashboard');
          }}
        />
      )}
      {open?.kind === 'cancel' && (
        <Ask
          title="Cancel this invitation?"
          words="It stops working straight away."
          yes="Cancel it"
          no="Keep it"
          onClose={close}
          run={async () => {
            const result = await revokeGivingInvitation(id, open.row.id);
            if (result.ok) return gone('Invitation cancelled');
            // Answered, cancelled or too late while this was open.
            if (result.status !== 404 && result.status !== 409)
              return whyRefused(result);
            gone('That invitation isn’t open any more');
          }}
        />
      )}
    </div>
  );
}

/** What someone can do, and whether they may withdraw. */
function Person({
  organisation,
  person,
  branch,
  onSaved,
  onRemove,
  onClose,
}: {
  organisation: GivingOrganisationDetail;
  person: GivingAdminRow;
  branch: string;
  onSaved: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [on, setOn] = useState(person.mayWithdraw);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const { role } = person;
  if (role === 'owner') return null;
  const may = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    setOn(next);
    const result = await setAdminMayWithdraw(
      organisation.id,
      person.adminId,
      next,
    );
    setBusy(false);
    if (result.ok) return onSaved();
    setOn(!next);
    setProblem(whyRefused(result));
  };
  return (
    <SetSheet title={person.name} busy={busy} onClose={onClose}>
      <p className="dr-soft">{whoLine({ role, mayWithdraw: false }, branch)}</p>
      <p className="dr-soft">
        {person.paused
          ? 'They can’t get in until Giving Pro is renewed.'
          : roleDoes(role)}
      </p>
      {role === 'hq_admin' &&
        !person.paused &&
        (organisation.role === 'owner' ? (
          <>
            <Switch
              title="Can withdraw"
              small="They can send gifts to your organisation’s bank. They can’t change the bank."
              on={on}
              onChange={(next) => void may(next)}
            />
            <Problem text={problem} />
          </>
        ) : (
          <dl>
            <Pair label="Can withdraw">{on ? 'Yes' : 'No'}</Pair>
          </dl>
        ))}
      <Quiet disabled={busy} onClick={onRemove}>
        {person.you ? 'Stop helping here' : 'Remove'}
      </Quiet>
    </SetSheet>
  );
}

const EMAIL = 'Enter an email, like name@example.com.';

/** Asking someone to help. They use their own TipMe account. */
function InviteSheet({
  organisation,
  roles,
  branches,
  onInvited,
  onFull,
  onLink,
  onClose,
}: {
  organisation: GivingOrganisationDetail;
  roles: readonly InvitedRole[];
  branches: GivingBranchRow[];
  onInvited: () => void;
  onFull: () => void;
  onLink: (link: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const free = organisation.plan === 'free';
  const [role, setRole] = useState<InvitedRole>('hq_admin');
  const [branchId, setBranchId] = useState('');
  const [by, setBy] = useState<'email' | 'link'>('email');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [told, setTold] = useState<ReturnType<typeof refusedBy>>({
    fields: {},
    form: '',
  });
  /** Who was just asked, by email. */
  const [made, setMade] = useState<string | null>(null);
  // Each answer takes the place of what was pressed: the focus goes to what comes next.
  const next = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLFieldSetElement>(null);
  const wasMade = useRef(false);
  useEffect(() => {
    if (made) next.current?.focus();
    else if (wasMade.current)
      first.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
    wasMade.current = made !== null;
  }, [made]);
  const inForce = branchesInForce(organisation);
  const noBranch = !branches.length
    ? 'You have no open branch yet. Add one in Branches first.'
    : !inForce
      ? 'Turn on “People choose a branch” in Branches first.'
      : '';
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setTold({ fields: {}, form: '' });
    if (role === 'branch_admin' && (noBranch || !branchId))
      return setTold({
        fields: { branchId: noBranch || 'Choose a branch.' },
        form: '',
      });
    setBusy(true);
    const result = await inviteGivingAdmin(organisation.id, {
      role,
      ...(role === 'branch_admin' ? { branchId } : {}),
      target: by === 'email' ? { kind: 'email', email } : { kind: 'link' },
    });
    setBusy(false);
    if (result.ok) {
      onInvited();
      const { link } = result.data;
      return link
        ? onLink(new URL(link, window.location.origin).toString())
        : setMade(email.trim());
    }
    if (free && result.code === 'GIVING_ADMIN_LIMIT') return onFull();
    setTold(
      refusedBy(result, {
        'target.email': EMAIL,
        email: EMAIL,
        branchId: 'That branch isn’t open. Choose another.',
      }),
    );
  };
  if (made)
    return (
      <SetSheet title="Invitation sent" onClose={onClose}>
        <p className="dr-soft" role="status">
          {made} has 7 days to answer.
        </p>
        <Main
          ref={next}
          type="button"
          onClick={() => {
            // Giving Free has one place, and that invitation holds it.
            if (free) return onFull();
            setMade(null);
            setEmail('');
          }}
        >
          Invite someone else
        </Main>
        <Quiet onClick={onClose}>Done</Quiet>
      </SetSheet>
    );
  return (
    <SetSheet title="Invite someone" busy={busy} onClose={onClose}>
      <form noValidate onSubmit={(event) => void send(event)}>
        <fieldset ref={first} className="dr-choices dr-people__roles">
          <legend>They’ll be</legend>
          {roles.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name={`${id}-role`}
                checked={role === option}
                onChange={() => setRole(option)}
              />
              <span>
                {roleLine(option)}
                <small>{roleDoes(option)}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {free && (
          <p className="dr-hint">
            Giving Pro adds Branch admin, Finance and Viewer.
          </p>
        )}
        {role === 'branch_admin' && (
          <>
            <label className="dr-field" htmlFor={`${id}-branch`}>
              Which branch
            </label>
            <select
              id={`${id}-branch`}
              className="dr-input"
              value={branchId}
              aria-invalid={told.fields['branchId'] ? true : undefined}
              aria-describedby={`${id}-branch-hint ${id}-branch-problem`}
              onChange={(event) => setBranchId(event.target.value)}
            >
              <option value="">Choose one</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
            {noBranch && !told.fields['branchId'] && (
              <p id={`${id}-branch-hint`} className="dr-hint">
                {noBranch}
              </p>
            )}
            <Problem
              id={`${id}-branch-problem`}
              text={told.fields['branchId']}
            />
          </>
        )}
        <p id={`${id}-by`} className="dr-field">
          Invite them by
        </p>
        <div className="dr-seg" role="group" aria-labelledby={`${id}-by`}>
          {(['email', 'link'] as const).map((way) => (
            <button
              key={way}
              type="button"
              aria-pressed={by === way}
              onClick={() => setBy(way)}
            >
              {way === 'email' ? 'Email' : 'Link'}
            </button>
          ))}
        </div>
        {by === 'email' ? (
          <Field
            label="Their email"
            type="email"
            inputMode="email"
            autoComplete="off"
            maxLength={254}
            value={email}
            error={told.fields['target.email'] ?? told.fields['email']}
            onChange={(event) => setEmail(event.target.value)}
          />
        ) : (
          <p className="dr-hint">
            Send it in any chat. It works for one person.
          </p>
        )}
        <Problem text={told.form} />
        <Main busy={busy}>
          {by === 'link' ? 'Make a link' : 'Send invitation'}
        </Main>
      </form>
    </SetSheet>
  );
}

/** The link, shown this once. */
function LinkSheet({
  link,
  name,
  onClose,
}: {
  link: string;
  name: string;
  onClose: () => void;
}) {
  // Said here, not on the page: the page is behind this.
  const [said, setSaid] = useState('');
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => next.current?.focus(), []);
  const share = async () => {
    if (!navigator.share) return void copyLink(link, setSaid);
    try {
      await navigator.share({
        text: `${name} invites you to help run their giving on TipMe.`,
        url: link,
      });
    } catch {
      // Closed the share sheet.
    }
  };
  return (
    <SetSheet title="Your link is ready" onClose={onClose}>
      <p className="dr-soft">
        It works once, for 7 days. You won’t see it again after you close this,
        so send it now.
      </p>
      <p className="dr-biz__url">{link.replace(/^https?:\/\//, '')}</p>
      <Main ref={next} type="button" onClick={() => void share()}>
        Share
      </Main>
      <Quiet onClick={() => void copyLink(link, setSaid)}>Copy link</Quiet>
      <p className="dr-fine" role="status">
        {said}
      </p>
    </SetSheet>
  );
}
