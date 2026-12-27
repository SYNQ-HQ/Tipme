'use client';
import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  GIVING_INVITED_ROLES,
  type GivingAdminRow,
  type GivingBranchRow,
  type GivingInvitationRow,
  type GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY, GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { GIVING_PRO_ROLES } from '@tipme/domain';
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

// Admins' state and actions (spec §3, §7, §8), shared by today's section and the poster Admins (the
// Giving board's G18), moved out of admins.tsx unchanged: the reads, the roles the plan allows,
// removing someone after a confirm step, withdrawing an invitation, inviting by email or by a
// one-time link, and the owner's "Can withdraw" switch on an HQ admin.

const COPY = GIVING_COPY.setup;
const WORDS = COPY.admins;
export type AdminLine = { tone: 'error' | 'status'; text: string };
const quiet: AdminLine = { tone: 'status', text: '' };
export type InvitedRole = (typeof GIVING_INVITED_ROLES)[number];

type Loaded = {
  admins: GivingAdminRow[];
  invitations: GivingInvitationRow[];
  branches: GivingBranchRow[];
};

export function useGivingAdmins(
  organisation: GivingOrganisationDetail,
  /**
   * The redesign reads again behind what is shown: a later read that fails leaves it there, and a
   * first one needs the branches too, or none would be told as fact.
   */
  { keep = false } = {},
) {
  const id = useId();
  const pro = organisation.plan === 'pro';
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [role, setRole] = useState<InvitedRole>('hq_admin');
  const [branchId, setBranchId] = useState('');
  const [how, setHow] = useState<'email' | 'link'>('email');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [line, setLine] = useState<AdminLine>(quiet);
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
      if (keep && !(admins.ok && invitations.ok && branches.ok))
        return setLoaded((shown) => shown ?? null);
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
  }, [organisation.id, attempt, keep]);

  const branchName = (branch?: string) =>
    loaded?.branches.find((entry) => entry.id === branch)?.name ?? '';
  const roles = GIVING_INVITED_ROLES.filter(
    (r) => pro || !GIVING_PRO_ROLES.includes(r),
  );
  const openBranches = (loaded?.branches ?? []).filter(
    (branch) => !branch.closed,
  );
  const open = (loaded?.invitations ?? []).filter(
    (entry) => entry.state === 'open',
  );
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
  /** The owner sees "Can withdraw" on an HQ admin's row, and only there (spec §8). */
  const showsCanWithdraw = (admin: GivingAdminRow) =>
    organisation.role === 'owner' && admin.role === 'hq_admin';

  return {
    id,
    pro,
    loaded,
    retry: reload,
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
  };
}

/**
 * The owner's "Can withdraw" switch on an HQ admin (spec §8): the switch moves at once; the
 * server's answer keeps it, or puts it back.
 */
export function useCanWithdraw({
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
  const [line, setLine] = useState<AdminLine>(quiet);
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
  return { fieldId, on, busy, line, change };
}
