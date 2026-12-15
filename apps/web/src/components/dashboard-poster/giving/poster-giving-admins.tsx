'use client';
import { useRef } from 'react';
import type { GivingAdminRow } from '@tipme/contracts';
import { GIVING_COPY, GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import {
  useCanWithdraw,
  useGivingAdmins,
  type InvitedRole,
} from '@/app/dashboard/giving/sections/use-giving-admins';
import { dateOf } from '@/lib/lagos-time';
import { adminRoleLine, adminsSay } from '@/lib/poster-giving-admins';
import { NavIcon } from '../nav-icons';
import {
  ConfirmSlip,
  Failed,
  Field,
  ListBody,
  Say,
  Status,
} from './poster-giving-list-parts';

// The poster Admins (the Giving board's G18, 15 Dec 2026), the body of its row under the Giving
// home's "Set up.", L1 calm on the base scene: the people (names only, never an email), the open
// invitations, and Invite someone by email or by a one-time link. "Can withdraw" shows only to the
// owner, on HQ admin rows. Presentation only: the reads, the roles the plan allows, removing after a
// confirm step, withdrawing an invitation, the link, the switch and every refusal (the admin limit
// among them) are today's (useGivingAdmins, useCanWithdraw). Styles: .dpglist and .dpgadm.

const COPY = GIVING_COPY.setup;
const WORDS = COPY.admins;

/** The owner's "Can withdraw" switch on an HQ admin: today's checkbox switch, drawn as the board's. */
function CanWithdraw({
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
    <span className="dpgadm-can">
      <label
        className="dpgadm-sw"
        htmlFor={fieldId}
        data-testid="giving-admin-can-withdraw"
      >
        <span>
          <span className="dp-sr">{admin.name} </span>
          {A.canWithdraw}
        </span>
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
      </label>
      <Status line={line} id={`${fieldId}-line`} />
    </span>
  );
}

export function PosterAdmins({ organisation }: SectionHandles) {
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
  // Each row's Remove, so a cancelled confirm hands focus back to it.
  const removeKeys = useRef(new Map<string, HTMLButtonElement>());

  if (loaded === undefined)
    return (
      <ListBody screen="dpgadm">
        <Skeleton label={COPY.loading} />
      </ListBody>
    );
  if (loaded === null)
    return (
      <ListBody screen="dpgadm">
        <Failed onRetry={retry} />
      </ListBody>
    );

  return (
    <ListBody screen="dpgadm" testId="giving-poster-admins">
      <Say
        say={adminsSay({ pro, lead: WORDS.lead, freeLimit: WORDS.freeLimit })}
      />
      {/* The people: names only, never an email or a phone (spec §3). */}
      <div className="dpglist-card">
        <ul className="dpglist-list" role="list">
          {loaded.admins.map((admin) => (
            <li
              key={admin.adminId}
              className="dpgadm-li"
              data-testid="giving-admin"
              data-paused={admin.paused ? 'true' : undefined}
            >
              <div className="dpglist-row">
                <span className="dpglist-txt">
                  <b>
                    {admin.name}
                    {admin.you && ` ${WORDS.you}`}
                  </b>
                  <small>
                    {adminRoleLine({
                      role: COPY.roles[admin.role],
                      branch: admin.branchId
                        ? WORDS.atBranch(branchName(admin.branchId))
                        : '',
                      paused: admin.paused ? WORDS.paused : '',
                    })}
                  </small>
                </span>
                {(showsCanWithdraw(admin) ||
                  (admin.role !== 'owner' && confirm !== admin.adminId)) && (
                  <span className="dpglist-keys">
                    {showsCanWithdraw(admin) && (
                      <CanWithdraw
                        organisationId={organisation.id}
                        admin={admin}
                      />
                    )}
                    {admin.role !== 'owner' && confirm !== admin.adminId && (
                      <button
                        ref={(node) => {
                          if (node) removeKeys.current.set(admin.adminId, node);
                          else removeKeys.current.delete(admin.adminId);
                        }}
                        type="button"
                        className="dp-pill dpglist-sm dpglist-bare"
                        aria-label={WORDS.removeLabel(admin.name)}
                        onClick={() => setConfirm(admin.adminId)}
                      >
                        {WORDS.remove}
                      </button>
                    )}
                  </span>
                )}
              </div>
              {admin.role !== 'owner' && confirm === admin.adminId && (
                <ConfirmSlip
                  tone="error"
                  label={WORDS.removeLabel(admin.name)}
                  text={WORDS.removeConfirm(admin.name)}
                  yes={WORDS.confirm}
                  busy={busy}
                  onYes={() => void remove(admin)}
                  onCancel={() => {
                    setConfirm(null);
                    // The Remove key is drawn again once the slip has gone: focus goes back to it.
                    requestAnimationFrame(() =>
                      removeKeys.current.get(admin.adminId)?.focus(),
                    );
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      </div>
      {open.length > 0 && (
        <section className="dpglist-card" aria-labelledby={`${id}-invited`}>
          <h3 id={`${id}-invited`} className="dpglist-h3">
            {WORDS.invitationsTitle}
          </h3>
          <ul className="dpglist-list" role="list">
            {open.map((invitation) => {
              const who = invitation.email ?? WORDS.invitationByLink;
              return (
                <li key={invitation.id}>
                  <div className="dpglist-row">
                    <span className="dpglist-txt">
                      <b>{who}</b>
                      <small>
                        {COPY.roles[invitation.role]}
                        {invitation.branchId
                          ? ` ${WORDS.atBranch(branchName(invitation.branchId))}`
                          : ''}{' '}
                        · {WORDS.expires(dateOf(invitation.expiresAt))}
                      </small>
                    </span>
                    <span className="dpglist-keys">
                      <button
                        type="button"
                        className="dp-pill dpglist-sm dpglist-bare"
                        aria-label={WORDS.withdrawLabel(who)}
                        disabled={busy}
                        onClick={() => void withdraw(invitation)}
                      >
                        {WORDS.withdraw}
                      </button>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <form
        className="dpglist-card dpglist-pad"
        noValidate
        aria-labelledby={`${id}-title`}
        onSubmit={(event) => void invite(event)}
      >
        <h3 id={`${id}-title`} className="dpglist-h3">
          {WORDS.inviteTitle}
        </h3>
        <div className="dpgt-form">
          <Field
            id={`${id}-role`}
            label={WORDS.role}
            hint={WORDS.roleHints[role]}
          >
            {(control) => (
              <select
                {...control}
                value={role}
                onChange={(event) => setRole(event.target.value as InvitedRole)}
              >
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {COPY.roles[r]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {role === 'branch_admin' && (
            <Field
              id={`${id}-branch`}
              label={WORDS.branch}
              error={errors['branchId']}
            >
              {(control) => (
                <select
                  {...control}
                  value={branchId}
                  onChange={(event) => setBranchId(event.target.value)}
                >
                  <option value="">{COPY.fields.branch}</option>
                  {openBranches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <fieldset className="dpglist-fs dpgt-full">
            <legend>{WORDS.how}</legend>
            {(['email', 'link'] as const).map((option) => (
              <label key={option} className="dpglist-chk">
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
            <Field
              id={`${id}-email`}
              label={WORDS.email}
              error={errors['email']}
            >
              {(control) => (
                <input
                  {...control}
                  type="email"
                  autoComplete="off"
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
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
            {how === 'email' ? WORDS.send : WORDS.makeLink}
          </button>
          <Status line={line} />
        </div>
        {link && (
          <div className="dpgadm-link" data-testid="giving-invitation-link">
            <b>{WORDS.linkTitle}</b>
            <p className="dpgt-hint">{WORDS.linkBody}</p>
            <input
              className="dpgt-inp"
              readOnly
              value={link}
              aria-label={WORDS.linkTitle}
              onFocus={(event) => event.target.select()}
            />
            <div className="dpglist-keys">
              <button
                type="button"
                className="dp-pill dpglist-sm dpglist-ghost"
                onClick={() => void copy()}
              >
                <NavIcon name="copy" />
                {WORDS.copy}
              </button>
              <Status line={{ tone: 'status', text: copied }} />
            </div>
          </div>
        )}
      </form>
    </ListBody>
  );
}
