import { useCallback, useState, type FormEvent } from 'react';
import type { HandleStatus, MyProfile } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { freeUsernameChangeOffered } from '@/lib/reset-setup';
import { apiFetch } from '@/lib/session-client';

// The website's own, but for changing the username: there, a problem looks the field up in the web page
// to put the cursor in it (`document`), which a phone doesn't have. The sheet shows it here.
export * from '@web/app/dashboard/settings/sections/use-my-page';

const renameErrors: Record<string, string> = {
  HANDLE_TAKEN: 'That username is taken. Please choose another.',
  HANDLE_CHANGE_PRO_REQUIRED: 'Username changes are part of TipMe Pro.',
  HANDLE_CHANGE_LIMIT: 'You’ve used all your username changes.',
  VALIDATION_FAILED:
    'Use 3 to 30 letters, numbers or underscores, with no spaces.',
};

/** Long enough for a slow phone connection; a modal can't wait on a request for ever. */
const HANDLE_REQUEST_TIMEOUT_MS = 15_000;

export function useHandleChange(_id: string) {
  const { profile, setProfile } = useRecipient();
  // An API older than PR-011 does not send it (the web app deploys first).
  const previous = profile.previousHandles ?? [];
  // Nor does an API older than the handle rule send the count: no number to show, but it can go on.
  const counted = profile.handleChanges;
  const left = counted ? Math.max(0, counted.allowed - counted.used) : null;
  // TipMe is taking the current username back: any plan may choose, and it isn't counted.
  const takeBack =
    profile.usernameTakeBack?.kind === 'current'
      ? profile.usernameTakeBack
      : null;
  // One free change, any plan: after TipMe gave the page a username (owner answer 4), or after a
  // reset until it is used or the page goes live (spec 2026-11-27 §3.3).
  const freeChange = freeUsernameChangeOffered(profile);
  const special = takeBack !== null || freeChange;
  const [handle, setHandle] = useState(profile.handle);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const closeConfirm = useCallback(() => setConfirming(null), []);
  const wanted = handle.trim().replace(/^@/, '').toLowerCase();

  const type = (value: string) => {
    setHandle(value);
    setError('');
  };

  /** Only asks to confirm a handle that can work; the server still has the last word. */
  const review = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (wanted.length < 3) {
      setError(renameErrors.VALIDATION_FAILED!);
      return;
    }
    setBusy(true);
    const check = await apiFetch<{ status: HandleStatus }>(
      `/v1/handles/${encodeURIComponent(wanted)}/availability`,
      { timeoutMs: HANDLE_REQUEST_TIMEOUT_MS },
    );
    setBusy(false);
    const status = check.ok ? check.data.status : 'available';
    if (status === 'invalid') setError(renameErrors.VALIDATION_FAILED!);
    else if (
      status === 'reserved' ||
      (status === 'taken' && !previous.includes(wanted))
    )
      setError(renameErrors.HANDLE_TAKEN!);
    else setConfirming(wanted);
  };

  const save = async (next: string) => {
    setBusy(true);
    const result = await apiFetch<MyProfile>('/v1/me/handle', {
      method: 'PUT',
      body: { handle: next },
      timeoutMs: HANDLE_REQUEST_TIMEOUT_MS,
    });
    const succeeded = (mine: MyProfile) => {
      setProfile(mine);
      setHandle(mine.handle);
    };
    if (result.ok) {
      setBusy(false);
      setConfirming(null);
      succeeded(result.data);
      return true;
    }
    // Refused for a reason, or the outcome is unknown (a lost connection, a timeout, a 5xx): either
    // way, show what is true now. Only a request that failed validation changed nothing for sure.
    const fresh =
      result.code === 'VALIDATION_FAILED'
        ? null
        : await apiFetch<MyProfile>('/v1/me/profile', {
            timeoutMs: HANDLE_REQUEST_TIMEOUT_MS,
          });
    setBusy(false);
    setConfirming(null);
    if (fresh?.ok && fresh.data.handle === next) {
      succeeded(fresh.data);
      return true;
    }
    if (fresh?.ok) setProfile(fresh.data);
    setError(
      renameErrors[result.code] ??
        (fresh?.ok
          ? 'We couldn’t change that. Please try again.'
          : 'We couldn’t tell whether that went through. Pull the page down to see your username.'),
    );
  };

  return {
    profile,
    previous,
    left,
    takeBack,
    freeChange,
    special,
    handle,
    type,
    confirming,
    closeConfirm,
    error,
    busy,
    wanted,
    review,
    save,
  };
}
