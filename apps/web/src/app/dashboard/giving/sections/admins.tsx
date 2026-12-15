'use client';
import type { GivingAdminRow } from '@tipme/contracts';
import { GIVING_COPY, GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Skeleton, StateLine } from '@tipme/ui';
import { dateOf } from '@/lib/lagos-time';
import type { SectionProps } from '../giving-shell';
import {
  useCanWithdraw,
  useGivingAdmins,
  type InvitedRole,
} from './use-giving-admins';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.admins;

/**
 * Admins (spec §3, §7): who helps run the organisation, the open invitations, and inviting someone
 * by email or by a one-time link (Task 4). Free has the owner and one admin; Pro adds more, branch
 * admins, Finance and Viewers. The owner is never removed. Names only: never an email or a phone.
 * Its state and actions are useGivingAdmins(), shared with the poster Admins.
 */
export function AdminsSection({ organisation }: SectionProps) {
  const {
    id,
    pro,
    loaded,
    retry,
    role,
    setRole,
    branchId,
    setBranchId,
    how,
    setHow,
    email,
    setEmail,
    errors,
    line,
    link,
    copied,
    busy,
    confirm,
    setConfirm,
    branchName,
    roles,
    openBranches,
    open,
    remove,
    withdraw,
    invite,
    copy,
    showsCanWithdraw,
  } = useGivingAdmins(organisation);

  if (loaded === undefined) return <Skeleton label={COPY.loading} />;
  if (loaded === null)
    return (
      <div className="business-managers">
        <StateLine tone="error">{COPY.loadFailed}</StateLine>
        <Button variant="secondary" onClick={retry}>
          {COPY.tryAgain}
        </Button>
      </div>
    );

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
            {showsCanWithdraw(admin) && (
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
            onChange={(event) => setRole(event.target.value as InvitedRole)}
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
 * HQ admin can be allowed. The switch moves at once; the server's answer keeps it, or puts it back
 * (useCanWithdraw, shared with the poster Admins).
 */
function CanWithdrawSwitch({
  organisationId,
  admin,
}: {
  organisationId: string;
  admin: GivingAdminRow;
}) {
  const A = GIVING_SETTLEMENT_COPY.admins;
  const { fieldId, on, busy, line, change } = useCanWithdraw({
    organisationId,
    admin,
  });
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
