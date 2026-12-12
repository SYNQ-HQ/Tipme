'use client';
import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  GIVING_INVITED_ROLES,
  type GivingAdminRow,
  type GivingBranchRow,
  type GivingInvitationRow,
} from '@tipme/contracts';
import { GIVING_COPY, GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { GIVING_PRO_ROLES } from '@tipme/domain';
import { Button, InputField, Skeleton, StateLine } from '@tipme/ui';
import { dateOf } from '@/lib/lagos-time';
import { setAdminMayWithdraw } from '@/lib/giving/giving-settlement-api';
import {
  inviteGivingAdmin,
  listGivingAdmins,
  listGivingBranches,
  listGivingInvitations,
  refusalOf,
  removeGivingAdmin,
  revokeGivingInvitation,
} from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.admins;
type Line = { tone: 'error' | 'status'; text: string };
const quiet: Line = { tone: 'status', text: '' };
type Invited = (typeof GIVING_INVITED_ROLES)[number];

type Loaded = {
  admins: GivingAdminRow[];
  invitations: GivingInvitationRow[];
  branches: GivingBranchRow[];
};

/**
 * Admins (spec §3, §7): who helps run the organisation, the open invitations, and inviting someone
 * by email or by a one-time link (Task 4). Free has the owner and one admin; Pro adds more, branch
 * admins, Finance and Viewers. The owner is never removed. Names only: never an email or a phone.
 */
export function AdminsSection({ organisation }: SectionProps) {
  const id = useId();
  const pro = organisation.plan === 'pro';
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [role, setRole] = useState<Invited>('hq_admin');
  const [branchId, setBranchId] = useState('');
  const [how, setHow] = useState<'email' | 'link'>('email');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<Line>(quiet);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([
      listGivingAdmins(organisation.id),
      listGivingInvitations(organisation.id),
      listGivingBranches(organisation.id),
    ]).then(([admins, invitations, branches]) => {
      if (!live) return;
      setLoaded(
        admins.ok && invitations.ok
          ? {
              admins: admins.data,
              invitations: invitations.data,
              branches: branches.ok ? branches.data : [],
            }
          : null,
      );
    });
    return () => {
      live = false;
    };
  }, [organisation.id, attempt]);

  if (loaded === undefined) return <Skeleton label={COPY.loading} />;
  if (loaded === null)
    return (
      <div className="business-managers">
        <StateLine tone="error">{COPY.loadFailed}</StateLine>
        <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
          {COPY.tryAgain}
        </Button>
      </div>
    );

  const branchName = (branch?: string) =>
    loaded.branches.find((entry) => entry.id === branch)?.name ?? '';
  const roles = GIVING_INVITED_ROLES.filter(
    (r) => pro || !GIVING_PRO_ROLES.includes(r),
  );
  const openBranches = loaded.branches.filter((branch) => !branch.closed);
  const open = loaded.invitations.filter((entry) => entry.state === 'open');
  const reload = () => setAttempt((n) => n + 1);

  const remove = async (admin: GivingAdminRow) => {
    setBusy(true);
    setLine(quiet);
    const result = await removeGivingAdmin(organisation.id, admin.adminId);
    setBusy(false);
    setConfirm(null);
    if (result.ok) {
      setLine({ tone: 'status', text: WORDS.removed(admin.name) });
      reload();
    } else setLine({ tone: 'error', text: refusalOf(result).form });
  };
  const withdraw = async (invitation: GivingInvitationRow) => {
    setBusy(true);
    setLine(quiet);
    const result = await revokeGivingInvitation(organisation.id, invitation.id);
    setBusy(false);
    if (result.ok) {
      setLine({ tone: 'status', text: WORDS.withdrawn });
      reload();
    } else setLine({ tone: 'error', text: refusalOf(result).form });
  };
  const invite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setLine(quiet);
    setLink(null);
    setCopied('');
    const result = await inviteGivingAdmin(organisation.id, {
      role,
      ...(role === 'branch_admin' ? { branchId } : {}),
      target: how === 'email' ? { kind: 'email', email } : { kind: 'link' },
    });
    setBusy(false);
    if (result.ok) {
      if (result.data.link)
        setLink(new URL(result.data.link, window.location.origin).toString());
      else setLine({ tone: 'status', text: WORDS.sent(email) });
      setEmail('');
      reload();
      return;
    }
    const told = refusalOf(result, {
      'target.email': COPY.fields.email,
      email: COPY.fields.email,
      branchId: COPY.fields.branch,
    });
    setErrors({
      ...(told.fields['target.email'] || told.fields['email']
        ? { email: COPY.fields.email }
        : {}),
      ...(told.fields['branchId'] ? { branchId: COPY.fields.branch } : {}),
    });
    if (told.form) setLine({ tone: 'error', text: told.form });
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(WORDS.copied);
    } catch {
      setCopied('');
    }
  };

  return (
    <div className="business-managers">
      <p className="tm-hint">{WORDS.lead}</p>
      {!pro && <p className="tm-hint">{WORDS.freeLimit}</p>}
      <ul className="business-managers__list" role="list">
        {loaded.admins.map((admin) => (
          <li
            key={admin.adminId}
            className="business-manager"
            data-testid="giving-admin"
            data-paused={admin.paused ? 'true' : undefined}
          >
            <span className="business-manager__text">
              <strong>
                {admin.name}{' '}
                {admin.you && <span className="tm-hint">{WORDS.you}</span>}
              </strong>
              <span className="tm-hint">
                {COPY.roles[admin.role]}
                {admin.branchId
                  ? ` ${WORDS.atBranch(branchName(admin.branchId))}`
                  : ''}
              </span>
              {admin.paused && (
                <span className="tm-hint" data-testid="giving-admin-paused">
                  {WORDS.paused}
                </span>
              )}
            </span>
            {organisation.role === 'owner' && admin.role === 'hq_admin' && (
              <CanWithdrawSwitch
                organisationId={organisation.id}
                admin={admin}
              />
            )}
            {admin.role !== 'owner' &&
              (confirm === admin.adminId ? (
                <div className="business-manager__confirm">
                  <p>{WORDS.removeConfirm(admin.name)}</p>
                  <div className="business-location__keys">
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void remove(admin)}
                    >
                      {WORDS.confirm}
                    </Button>
                    <Button variant="quiet" onClick={() => setConfirm(null)}>
                      {COPY.cancel}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="quiet"
                  aria-label={WORDS.removeLabel(admin.name)}
                  onClick={() => setConfirm(admin.adminId)}
                >
                  {WORDS.remove}
                </Button>
              ))}
          </li>
        ))}
      </ul>
      {open.length > 0 && (
        <>
          <h3>{WORDS.invitationsTitle}</h3>
          <ul className="business-managers__list" role="list">
            {open.map((invitation) => {
              const who = invitation.email ?? WORDS.invitationByLink;
              return (
                <li key={invitation.id} className="business-manager">
                  <span className="business-manager__text">
                    <strong>{who}</strong>
                    <span className="tm-hint">
                      {COPY.roles[invitation.role]}
                      {invitation.branchId
                        ? ` ${WORDS.atBranch(branchName(invitation.branchId))}`
                        : ''}{' '}
                      · {WORDS.expires(dateOf(invitation.expiresAt))}
                    </span>
                  </span>
                  <Button
                    variant="quiet"
                    aria-label={WORDS.withdrawLabel(who)}
                    disabled={busy}
                    onClick={() => void withdraw(invitation)}
                  >
                    {WORDS.withdraw}
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <form
        className="business-location__form giving-add"
        noValidate
        aria-labelledby={`${id}-title`}
        onSubmit={(event) => void invite(event)}
      >
        <h3 id={`${id}-title`}>{WORDS.inviteTitle}</h3>
        <div className="tm-field">
          <label htmlFor={`${id}-role`}>{WORDS.role}</label>
          <p id={`${id}-role-hint`} className="tm-hint">
            {WORDS.roleHints[role]}
          </p>
          <select
            id={`${id}-role`}
            className="tm-input"
            value={role}
            aria-describedby={`${id}-role-hint`}
            onChange={(event) => setRole(event.target.value as Invited)}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {COPY.roles[r]}
              </option>
            ))}
          </select>
        </div>
        {role === 'branch_admin' && (
          <div className="tm-field">
            <label htmlFor={`${id}-branch`}>{WORDS.branch}</label>
            <select
              id={`${id}-branch`}
              className="tm-input"
              value={branchId}
              aria-invalid={Boolean(errors['branchId'])}
              onChange={(event) => setBranchId(event.target.value)}
            >
              <option value="">{COPY.fields.branch}</option>
              {openBranches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
            {errors['branchId'] && (
              <p className="tm-field-error" role="alert">
                {errors['branchId']}
              </p>
            )}
          </div>
        )}
        <fieldset className="giving-choices">
          <legend>{WORDS.how}</legend>
          {(['email', 'link'] as const).map((option) => (
            <label key={option} className="giving-choice">
              <input
                type="radio"
                name={`${id}-how`}
                value={option}
                checked={how === option}
                onChange={() => setHow(option)}
              />
              <span>{option === 'email' ? WORDS.byEmail : WORDS.byLink}</span>
            </label>
          ))}
        </fieldset>
        {how === 'email' && (
          <InputField
            id={`${id}-email`}
            label={WORDS.email}
            type="email"
            autoComplete="off"
            maxLength={254}
            value={email}
            error={errors['email']}
            onChange={(event) => setEmail(event.target.value)}
          />
        )}
        <div className="business-details__send">
          <Button type="submit" variant="secondary" disabled={busy}>
            {how === 'email' ? WORDS.send : WORDS.makeLink}
          </Button>
          <StateLine tone={line.tone}>{line.text}</StateLine>
        </div>
      </form>
      {link && (
        <div className="giving-link" data-testid="giving-invitation-link">
          <p>
            <strong>{WORDS.linkTitle}</strong>
          </p>
          <p className="tm-hint">{WORDS.linkBody}</p>
          <input
            className="tm-input"
            readOnly
            value={link}
            aria-label={WORDS.linkTitle}
            onFocus={(event) => event.target.select()}
          />
          <div className="business-location__keys">
            <Button variant="secondary" onClick={() => void copy()}>
              {WORDS.copy}
            </Button>
            <StateLine tone="status">{copied}</StateLine>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The owner's "Can withdraw" switch on an HQ admin (spec §8): only the owner sees it, and only an
 * HQ admin can be allowed. The switch moves at once; the server's answer keeps it, or puts it back.
 */
function CanWithdrawSwitch({
  organisationId,
  admin,
}: {
  organisationId: string;
  admin: GivingAdminRow;
}) {
  const A = GIVING_SETTLEMENT_COPY.admins;
  const fieldId = useId();
  const [on, setOn] = useState(admin.mayWithdraw);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<Line>(quiet);
  const change = async (next: boolean) => {
    setOn(next);
    setBusy(true);
    setLine(quiet);
    const result = await setAdminMayWithdraw(
      organisationId,
      admin.adminId,
      next,
    );
    setBusy(false);
    if (result.ok)
      setLine({
        tone: 'status',
        text: next ? A.allowed(admin.name) : A.stopped(admin.name),
      });
    else {
      setOn(!next);
      setLine({ tone: 'error', text: A.notSaved });
    }
  };
  return (
    <div className="giving-can-withdraw">
      <label
        className="tip-remember on-today__switch"
        htmlFor={fieldId}
        data-testid="giving-admin-can-withdraw"
      >
        <input
          id={fieldId}
          type="checkbox"
          role="switch"
          checked={on}
          aria-busy={busy}
          aria-describedby={line.text ? `${fieldId}-line` : undefined}
          onChange={(event) => {
            if (!busy) void change(event.target.checked);
          }}
        />
        <span>
          <span className="sr-only">{admin.name} </span>
          {A.canWithdraw}
        </span>
      </label>
      <StateLine tone={line.tone} id={`${fieldId}-line`}>
        {line.text}
      </StateLine>
    </div>
  );
}
