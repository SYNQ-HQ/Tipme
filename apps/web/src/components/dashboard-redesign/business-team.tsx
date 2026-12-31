'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type {
  BusinessDetail,
  InvitationRow,
  ManagerRow,
  MemberRow,
} from '@tipme/contracts';
import { removeMember, revokeInvitation } from '@/lib/business/members-api';
import {
  announceRolesChanged,
  listManagers,
  removeManager,
} from '@/lib/business/setup-api';
import { OWNER_CANCELLED } from '@/lib/business/owner-code-words';
import { useBusinessLive } from '@/lib/business/use-business-live';
import { teamFull } from '@/lib/redesign-suggestions';
import { stageDay } from '@/lib/referral-dates';
import { InviteSheet } from './business-invite';
import { Ask, FAILED } from './business-parts';
import type { PlanModel } from './business-plan';
import { useCodes, type Invitations } from './business-reads';
import { StaffWait, type Staff } from './business-today';
import { Bone } from './parts';
import { Price } from './pro-pay';
import { Main, Quiet, SetRow, SetSheet } from './settings-parts';
import { StaffBadge } from './staff-badge';
import { notNow, useSuggestions } from './suggestion';

function useManagers(businessId: string) {
  const [rows, setRows] = useState<ManagerRow[] | null | undefined>();
  const reload = useCallback(() => {
    void listManagers(businessId).then((result) =>
      setRows((shown) => (result.ok ? result.data : (shown ?? null))),
    );
  }, [businessId]);
  useEffect(reload, [reload]);
  useBusinessLive(reload);
  return { rows, reload };
}

type Open =
  | { kind: 'invite'; again?: InvitationRow }
  | { kind: 'person'; person: MemberRow }
  | { kind: 'remove'; person: MemberRow }
  | { kind: 'cancel'; row: InvitationRow }
  | { kind: 'manager'; row: ManagerRow };

const invited = (row: InvitationRow) =>
  row.target === 'email'
    ? (row.email ?? 'By email')
    : row.target === 'user'
      ? row.handle
        ? `@${row.handle}`
        : 'A TipMe page'
      : 'A link you made';

/** Everyone who works here, who is asked to join, and who runs it. */
export function BusinessTeam({
  business,
  plan,
  staff,
  invitations,
  say,
  onChange,
  onChoose,
}: {
  business: BusinessDetail;
  /** Business Pro for this business; null where it isn't switched on. */
  plan: PlanModel | null;
  staff: Staff;
  invitations: Invitations;
  say: (words: string) => void;
  /** Someone joined, was asked or left: the business's counts are read again. */
  onChange: () => void;
  onChoose: () => void;
}) {
  const owner = business.you.role === 'owner';
  const [open, setOpen] = useState<Open | null>(null);
  const managers = useManagers(business.id);
  const codes = useCodes(business);
  const close = () => setOpen(null);
  const placeName = (id?: string) =>
    business.locations.find((place) => place.id === id)?.name ?? '';
  const free =
    business.freeLimits?.applies && business.freeLimits.overLimit
      ? business.freeLimits
      : null;
  const { members } = staff;
  const paused = (members ?? []).filter((person) =>
    free?.pausedMemberIds.includes(person.memberId),
  );
  const taking = (members ?? []).filter((person) => !paused.includes(person));
  const { usage } = business;
  const suggestions = useSuggestions();
  const [away, setAway] = useState(false);
  const cap = useRef<HTMLParagraphElement>(null);
  const full = teamFull({
    open: suggestions.data?.team ?? false,
    owner,
    paused: business.status === 'suspended' || free !== null,
    usage,
    canBuy: plan?.canBuy ?? false,
    priceMinor: plan?.pro?.price?.amountMinor ?? null,
  });
  const putAway = async () => {
    // The button goes with the card: focus moves to the line that takes its place.
    flushSync(() => setAway(true));
    cap.current?.focus({ preventScroll: true });
    if (await notNow('team')) return say('Hidden for a month');
    setAway(false);
    say('That didn’t work. Try again.');
  };
  const changed = (words: string) => {
    close();
    say(words);
    staff.reload();
    invitations.reload();
    onChange();
  };
  const row = (person: MemberRow) => (
    <SetRow
      key={person.memberId}
      title={person.shownName}
      now={`@${person.profileHandle}, ${placeName(person.locationId)}`}
      after={
        person.onShift && <span className="dr-tag dr-tag--good">On today</span>
      }
      onClick={() => setOpen({ kind: 'person', person })}
    />
  );
  return (
    <div className="dr-setcol">
      {business.status !== 'suspended' && (
        <div className="dr-biz__acts">
          <button
            type="button"
            className="dr-btn dr-btn--white"
            onClick={() => setOpen({ kind: 'invite' })}
          >
            Invite someone
          </button>
        </div>
      )}
      {!members ? (
        <StaffWait staff={staff} />
      ) : members.length === 0 ? (
        <section className="dr-card">
          <p className="dr-lead">Nobody has joined yet</p>
          <p className="dr-quiet">
            Invite someone by email, a link, or their TipMe username.
          </p>
        </section>
      ) : (
        <>
          <section
            className="dr-panel dr-setlist"
            aria-label={free ? 'Taking tips' : 'Staff'}
          >
            <h2>{free ? 'Taking tips' : 'Staff'}</h2>
            {taking.map(row)}
            {free && owner && (
              <SetRow
                title="Change who takes tips"
                now={`Free covers ${free.staffLimit} staff`}
                onClick={onChoose}
              />
            )}
          </section>
          {paused.length > 0 && (
            <>
              <section className="dr-panel dr-setlist" aria-label="Tips paused">
                <h2>Tips paused</h2>
                {paused.map(row)}
              </section>
              <p className="dr-biz__cap">
                They’re still on your team, and their own pages still take tips.
              </p>
            </>
          )}
        </>
      )}
      {invitations.rows === null && (
        <p className="dr-biz__cap" role="alert">
          The open invitations didn’t load.{' '}
          <button
            type="button"
            className="dr-textbtn"
            onClick={invitations.reload}
          >
            Try again
          </button>
        </p>
      )}
      {invitations.rows && invitations.rows.length > 0 && (
        <section className="dr-panel" aria-label="Waiting to join">
          <h2>Waiting to join</h2>
          <ul className="dr-setlinks">
            {invitations.rows.map((entry) => (
              <li key={entry.id}>
                <span>
                  <b>{invited(entry)}</b>
                  <small>
                    {entry.kind === 'staff'
                      ? 'Staff'
                      : entry.role === 'owner'
                        ? 'Owner'
                        : 'Manager'}
                    {entry.locationId && ` at ${placeName(entry.locationId)}`}.
                    Works until {stageDay(entry.expiresAt)}
                  </small>
                </span>
                <button
                  type="button"
                  className="dr-btn dr-btn--quiet dr-btn--small"
                  onClick={() => setOpen({ kind: 'cancel', row: entry })}
                >
                  Cancel
                  <span className="sr-only">
                    {' '}
                    the invitation: {invited(entry)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {invitations.cancelled.length > 0 && (
        <section className="dr-panel" aria-label="Owners to invite again">
          <h2>Owners to invite again</h2>
          <p className="dr-soft">{OWNER_CANCELLED}</p>
          <ul className="dr-setlinks">
            {invitations.cancelled.map((entry) => (
              <li key={entry.id}>
                <span>
                  <b>{invited(entry)}</b>
                  <small>Owner. Cancelled</small>
                </span>
                <button
                  type="button"
                  className="dr-btn dr-btn--quiet dr-btn--small"
                  onClick={() => setOpen({ kind: 'invite', again: entry })}
                >
                  Send again
                  <span className="sr-only"> to {invited(entry)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="dr-panel" aria-label="Who runs it">
        <h2>Who runs it</h2>
        {managers.rows === undefined ? (
          <div role="status" className="dr-bones">
            <span className="sr-only">Loading who runs it</span>
            <Bone height={44} />
          </div>
        ) : managers.rows === null ? (
          <div role="alert">
            <p className="dr-soft">This didn’t load.</p>
            <button
              type="button"
              className="dr-panel__link"
              onClick={managers.reload}
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <ul className="dr-setlinks">
              {managers.rows.map((entry) => (
                <li key={entry.managerId}>
                  <span>
                    <b>
                      {entry.name}
                      {entry.you && ', you'}
                    </b>
                    <small>
                      {entry.role === 'owner'
                        ? 'Owner'
                        : `Manager at ${placeName(entry.locationId)}`}
                    </small>
                  </span>
                  {owner && (entry.role !== 'owner' || entry.you) && (
                    <button
                      type="button"
                      className="dr-btn dr-btn--quiet dr-btn--small"
                      onClick={() => setOpen({ kind: 'manager', row: entry })}
                    >
                      {entry.you ? 'Step down' : 'Remove'}
                      {!entry.you && (
                        <span className="sr-only"> {entry.name}</span>
                      )}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {owner &&
              managers.rows.some(
                (entry) => entry.role === 'owner' && !entry.you,
              ) && (
                <p className="dr-soft">
                  To remove another owner,{' '}
                  <Link className="dr-inline" href="/dashboard/help">
                    ask TipMe
                  </Link>
                  . We check with both of you first.
                </p>
              )}
          </>
        )}
      </section>
      {full && !away ? (
        <section
          className="dr-card dr-sug"
          aria-labelledby="dr-full"
          data-testid="suggestion"
        >
          <h2 id="dr-full">{full.title}</h2>
          <p className="dr-small">
            {full.room} <Price minor={full.priceMinor} /> a month.
          </p>
          <div className="dr-acts">
            <a className="dr-btn dr-btn--white dr-btn--small" href="#plan">
              See Business Pro
            </a>
            <button
              type="button"
              className="dr-btn dr-btn--small"
              onClick={() => void putAway()}
            >
              Not now
            </button>
          </div>
        </section>
      ) : (
        usage &&
        usage.plan === 'free' &&
        !free && (
          <p className="dr-biz__cap" ref={cap} tabIndex={-1}>
            {usage.staff.used} of {usage.staff.limit} staff on Free, with
            invitations.
          </p>
        )
      )}

      {open?.kind === 'invite' && (
        <InviteSheet
          business={business}
          start={open.again}
          say={say}
          onClose={close}
          onInvited={() => {
            invitations.reload();
            onChange();
          }}
        />
      )}
      {open?.kind === 'person' && (
        <SetSheet title={open.person.shownName} onClose={close}>
          <p className="dr-soft">
            @{open.person.profileHandle}, {placeName(open.person.locationId)}
          </p>
          <PersonCode
            business={business}
            person={open.person}
            paused={paused.includes(open.person)}
            codes={codes}
          />
          <Quiet
            onClick={() => setOpen({ kind: 'remove', person: open.person })}
          >
            Remove from the team
          </Quiet>
        </SetSheet>
      )}
      {open?.kind === 'remove' && (
        <Ask
          title={`Remove ${open.person.shownName}?`}
          words="They stop showing straight away. Their tips stay theirs."
          yes="Remove"
          no="Keep them"
          onClose={close}
          run={async () => {
            const result = await removeMember(
              business.id,
              open.person.memberId,
            );
            // 404: they had already left.
            if (!result.ok && result.status !== 404) return FAILED;
            changed(`${open.person.shownName} is no longer on your team`);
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
            const result = await revokeInvitation(business.id, open.row.id);
            if (result.ok) return changed('Invitation cancelled');
            // Answered while this was open: the list says what became of it.
            if (result.status !== 404 && result.status !== 409) return FAILED;
            changed('That invitation was already answered');
          }}
        />
      )}
      {open?.kind === 'manager' && (
        <Ask
          title={
            open.row.you
              ? `Stop running ${business.name}?`
              : `Remove ${open.row.name}?`
          }
          words={
            open.row.you
              ? 'Another owner can invite you again.'
              : `They can’t manage ${placeName(open.row.locationId)} any more.`
          }
          yes={open.row.you ? 'Step down' : 'Remove'}
          no={open.row.you ? 'Stay' : 'Keep them'}
          onClose={close}
          run={async () => {
            const result = await removeManager(business.id, open.row.managerId);
            if (!result.ok && result.status !== 404)
              return result.code === 'BUSINESS_LAST_OWNER'
                ? 'You’re the only owner. Invite another owner first.'
                : FAILED;
            changed(open.row.you ? 'You stepped down' : 'Removed');
            managers.reload();
            if (open.row.you) announceRolesChanged();
          }}
        />
      )}
    </div>
  );
}

/** Their badge to print or save, or why there is none now. */
function PersonCode({
  business,
  person,
  paused,
  codes: { answer, retry },
}: {
  business: BusinessDetail;
  person: MemberRow;
  paused: boolean;
  codes: ReturnType<typeof useCodes>;
}) {
  if (paused)
    return (
      <p className="dr-soft">
        Tips are paused here on the Free plan. Their badge works again when you
        renew or choose them.
      </p>
    );
  if (business.status !== 'verified') return null;
  if (!answer)
    return (
      <div role="status" className="dr-bones">
        <span className="sr-only">Loading their badge</span>
        <Bone height={200} />
      </div>
    );
  if (answer.state !== 'ready')
    return (
      <div role="alert">
        <p className="dr-soft">Their badge didn’t load.</p>
        <button type="button" className="dr-panel__link" onClick={retry}>
          Try again
        </button>
      </div>
    );
  const code = answer.codes.staff.find(
    (entry) => entry.memberId === person.memberId,
  );
  if (!code)
    return (
      <p className="dr-soft">
        Their badge is ready once their own TipMe page is live.
      </p>
    );
  return (
    <StaffBadge
      path={code.path}
      name={person.shownName}
      business={business.name}
      label={`${person.shownName}’s badge`}
      fileName={`tipme-${business.slug}-${person.profileHandle}-badge.png`}
    >
      {(download) => (
        <Main type="button" onClick={download}>
          Download badge
        </Main>
      )}
    </StaffBadge>
  );
}
