import { useState } from 'react';
import type {
  GivingAdminRow,
  GivingBranchRow,
  GivingInvitationRow,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { branchesInForce, GIVING_FREE_ADMIN_LIMIT } from '@tipme/domain';
import type { InvitedRole } from '@/app/dashboard/giving/sections/use-giving-admins';
import { setAdminMayWithdraw } from '@/lib/giving/giving-settlement-api';
import {
  inviteGivingAdmin,
  removeGivingAdmin,
  revokeGivingInvitation,
} from '@/lib/giving/setup-api';
import { refusedBy, whyRefused } from '@/lib/redesign-giving-lists';

// Who helps run an organisation: what is worked out, asked and sent, for either phone's drawing of it.

/** Giving Free has one place besides the owner's, and an open invitation holds it until it is answered. */
export const noRoom = (
  { plan }: Pick<GivingOrganisationDetail, 'plan'>,
  admins: readonly Pick<GivingAdminRow, 'role' | 'paused'>[],
  open: readonly unknown[],
): boolean =>
  plan === 'free' &&
  admins.filter(({ role, paused }) => role !== 'owner' && !paused).length +
    open.length >=
    GIVING_FREE_ADMIN_LIMIT;

type Done = { done: string } | { refused: string };
/** Already removed by someone else is as good as done. */
export async function removePerson(
  organisationId: string,
  { adminId }: Pick<GivingAdminRow, 'adminId'>,
): Promise<Done> {
  const result = await removeGivingAdmin(organisationId, adminId);
  if (!result.ok && result.status !== 404)
    return { refused: whyRefused(result) };
  return { done: result.ok ? 'Removed' : 'They aren’t here any more' };
}
export async function cancelInvitation(
  organisationId: string,
  { id }: Pick<GivingInvitationRow, 'id'>,
): Promise<Done> {
  const result = await revokeGivingInvitation(organisationId, id);
  if (result.ok) return { done: 'Invitation cancelled' };
  // Answered, cancelled or too late while this was open.
  return result.status === 404 || result.status === 409
    ? { done: 'That invitation isn’t open any more' }
    : { refused: whyRefused(result) };
}

/** Whether an HQ admin may withdraw: the switch moves at once, and goes back if it wasn't kept. */
export function useMaySend({
  organisationId,
  person,
  setBusy,
  onSaved,
}: {
  organisationId: string;
  person: Pick<GivingAdminRow, 'adminId' | 'mayWithdraw'>;
  setBusy: (busy: boolean) => void;
  onSaved: () => void;
}) {
  const [on, setOn] = useState(person.mayWithdraw);
  const [problem, setProblem] = useState('');
  const change = async (next: boolean) => {
    setBusy(true);
    setProblem('');
    setOn(next);
    const result = await setAdminMayWithdraw(
      organisationId,
      person.adminId,
      next,
    );
    setBusy(false);
    if (result.ok) return onSaved();
    setOn(!next);
    setProblem(whyRefused(result));
  };
  return { on, problem, change };
}

const EMAIL = 'Enter an email, like name@example.com.';
/** What asking someone came to. The link is given only this once. */
export type Asked =
  { kind: 'email'; email: string } | { kind: 'link'; link: string } | 'full';

/** Asking someone to help. They use their own TipMe account. */
export function useAsking({
  organisation,
  branches,
  setBusy,
  onAsked,
}: {
  organisation: GivingOrganisationDetail;
  /** The open ones. */
  branches: readonly GivingBranchRow[];
  setBusy: (busy: boolean) => void;
  onAsked: (asked: Asked) => void;
}) {
  const [role, setRole] = useState<InvitedRole>('hq_admin');
  const [branchId, setBranchId] = useState('');
  const [by, setBy] = useState<'email' | 'link'>('email');
  const [email, setEmail] = useState('');
  const [told, setTold] = useState<ReturnType<typeof refusedBy>>({
    fields: {},
    form: '',
  });
  const noBranch = !branches.length
    ? 'You have no open branch yet. Add one in Branches first.'
    : !branchesInForce(organisation)
      ? 'Turn on “People choose a branch” in Branches first.'
      : '';
  const send = async () => {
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
      const { link } = result.data;
      return onAsked(
        link
          ? {
              kind: 'link',
              link: new URL(link, window.location.origin).toString(),
            }
          : { kind: 'email', email: email.trim() },
      );
    }
    if (organisation.plan === 'free' && result.code === 'GIVING_ADMIN_LIMIT')
      return onAsked('full');
    setTold(
      refusedBy(result, {
        'target.email': EMAIL,
        email: EMAIL,
        branchId: 'That branch isn’t open. Choose another.',
      }),
    );
  };
  return {
    role,
    setRole,
    branchId,
    setBranchId,
    by,
    setBy,
    email,
    setEmail,
    /** Why a branch can't be looked after yet, or ''. */
    noBranch,
    wrong: {
      branch: told.fields['branchId'] ?? '',
      email: told.fields['target.email'] ?? told.fields['email'] ?? '',
      form: told.form,
    },
    send,
  };
}
