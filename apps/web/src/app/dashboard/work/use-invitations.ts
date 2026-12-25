'use client';
import { useCallback, useEffect, useState } from 'react';
import type { InvitationPreview, MyInvitations } from '@tipme/contracts';
import { clearJoinLink, takeJoinCode } from '@/lib/business/join-link';
import {
  loadMyInvitations,
  previewInvitation,
  setInvitationBlock,
  workChanged,
} from '@/lib/business/members-api';

export type InvitationOutcome = 'accepted' | 'declined' | 'stopped';
export type InvitationProblem = 'not_live' | 'invalid' | 'already' | 'failed';

export const invitationProblem = (code: string): InvitationProblem =>
  code === 'MEMBER_NOT_TIPPABLE'
    ? 'not_live'
    : code === 'INVITATION_INVALID'
      ? 'invalid'
      : code === 'ALREADY_A_MEMBER'
        ? 'already'
        : 'failed';

/**
 * The invitations waiting for this account, as today's Work page and the redesign both read them:
 * one opened from a link or an email (`#join=`, kept through sign-in), and those sent to this
 * account's username or proven email.
 */
export function useInvitations(say: (words: string) => void) {
  const [linked, setLinked] = useState<
    | { code: string; preview: InvitationPreview }
    | { code: string; invalid: true }
    | null
  >(null);
  const [mine, setMine] = useState<MyInvitations | null>(null);

  const reload = useCallback(() => {
    void loadMyInvitations().then((result) =>
      setMine(result.ok ? result.data : null),
    );
  }, []);
  useEffect(() => {
    reload();
    const code = takeJoinCode();
    if (!code) return;
    void previewInvitation({ code }).then((result) => {
      if (result.ok) setLinked({ code, preview: result.data });
      else if (result.status === 404) {
        setLinked({ code, invalid: true });
        clearJoinLink();
      }
      // A passing failure keeps the link, so a reload can try again.
    });
  }, [reload]);

  const invitations = mine?.invitations ?? [];
  const preview = linked && 'preview' in linked ? linked.preview : null;
  return {
    invitations,
    blocked: mine?.blocked ?? [],
    /** The link that was opened can't be used any more. */
    linkInvalid: linked !== null && 'invalid' in linked,
    /** The opened link's invitation, unless it is one of `invitations` already. */
    linked:
      linked &&
      preview &&
      !invitations.some(
        (i) =>
          i.businessName === preview.businessName &&
          i.locationName === preview.locationName &&
          i.kind === preview.kind,
      )
        ? { code: linked.code, preview }
        : null,
    answered: (name: string, outcome: InvitationOutcome, fromLink: boolean) => {
      if (fromLink) {
        clearJoinLink();
        setLinked(null);
      }
      say(
        outcome === 'accepted'
          ? `You joined ${name}.`
          : outcome === 'declined'
            ? `You declined the invitation from ${name}.`
            : `${name} can’t invite you any more.`,
      );
      reload();
      if (outcome === 'accepted') workChanged();
    },
    allow: async (entry: { businessId: string; name: string }) => {
      const result = await setInvitationBlock(entry.businessId, false);
      if (!result.ok) return false;
      say(`${entry.name} can invite you again.`);
      reload();
      return true;
    },
  };
}
