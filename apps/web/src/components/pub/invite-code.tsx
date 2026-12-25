'use client';
import { useState } from 'react';
import {
  ReferralField,
  type ReferralFieldState,
} from '@/components/account/referral-field';
import { useReferralConfigState } from '@/lib/referral-client';

/**
 * The invite code on sign up's email step: one line that opens the field, or the code itself when it
 * came with the link they opened. The field, its remembered code and its check are today's
 * (ReferralField); while invite codes are off there is nothing here and no space.
 */
export function InviteCode({
  id,
  state,
  onState,
}: {
  id: string;
  state: ReferralFieldState;
  onState: Parameters<typeof ReferralField>[0]['onState'];
}) {
  const { config, ready } = useReferralConfigState();
  const [open, setOpen] = useState(false);
  if (!ready || !config) return null;
  // One line either way, so a code that arrives late never moves the button under a finger.
  const linked = state.locked && state.code !== '';
  return (
    <div className="pub-invite">
      {linked ? (
        <p>
          Invite code: <b>{state.code}</b>
        </p>
      ) : (
        !open && (
          <button
            type="button"
            className="pub-link"
            onClick={() => {
              setOpen(true);
              // Drawn already, only hidden: shown before the focus moves to it.
              requestAnimationFrame(() => document.getElementById(id)?.focus());
            }}
          >
            Have an invite code?
          </button>
        )
      )}
      <div hidden={linked || !open}>
        <ReferralField
          id={id}
          state={state}
          onState={onState}
          label="Invite code"
        />
      </div>
    </div>
  );
}
