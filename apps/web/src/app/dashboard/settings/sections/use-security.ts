'use client';
import { useContext, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  MyProfile,
  PendingEmailRecovery,
  RecoveryEmailStatus,
  SessionView,
} from '@tipme/contracts';
import { AccountContext } from '@/components/account/account-context';
import { RecipientContext } from '@/components/account/recipient-context';
import { usePosterCodes } from '@/components/dashboard-poster/settings/poster-codes';
import { useLiveEvents } from '@/components/live/live-provider';
import {
  CODE_EXPIRED_WORDS,
  codeRequestRefusal,
  lockedWords,
  recoveryCheckWords,
  recoveryCodeRequestWords,
} from '@/lib/email-code-words';
import { RECOVERY_EMAIL_CHANGED } from '@/lib/owner-attention';
import { apiFetch } from '@/lib/session-client';

// Sign-in and security's reads and requests, for today's Settings and the redesigned one.

const ACCOUNT_CHANGED = ['account.changed'] as const;

const STAFF_EMAIL_LOCKED_NOTE =
  'Staff can’t change their sign-in email here. Contact the owner, who can have it changed.';

/** Someone asked (by email) to move this account to a new number: the owner can stop it. */
export function useNumberMove() {
  const [pending, setPending] = useState<
    { id: string; newPhoneHint: string; effectiveAt: string }[]
  >([]);
  const [round, setRound] = useState(0);
  // Changed on another tab or device (live updates): read again. Not on a resync: settings.
  useLiveEvents(ACCOUNT_CHANGED, async () => setRound((n) => n + 1), {
    resync: false,
  });
  useEffect(() => {
    void apiFetch<{ id: string; newPhoneHint: string; effectiveAt: string }[]>(
      '/v1/me/recovery',
    ).then((result) => {
      if (result.ok) setPending(result.data);
    });
  }, [round]);
  const cancel = async () => {
    await apiFetch('/v1/me/recovery/cancel', { method: 'POST', body: {} });
    setRound((n) => n + 1);
  };
  return { pending, cancel };
}

/** A recovery of this account is waiting out its 24 hours: the owner can stop it. */
export function useEmailMove() {
  const [pending, setPending] = useState<PendingEmailRecovery[]>([]);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  // Changed on another tab or device (live updates): read again. Not on a resync: settings.
  useLiveEvents(ACCOUNT_CHANGED, async () => setRound((n) => n + 1), {
    resync: false,
  });
  useEffect(() => {
    void apiFetch<PendingEmailRecovery[]>('/v1/me/email-recoveries').then(
      (result) => {
        if (result.ok) setPending(result.data);
      },
    );
  }, [round]);
  const first = pending[0];
  const cancel = async () => {
    const result = await apiFetch('/v1/me/recovery/cancel', {
      method: 'POST',
      body: {},
    });
    if (result.ok) setRound((n) => n + 1);
    else setFailed(true);
  };
  return { first, failed, cancel };
}

/** Taking the way back in away needs the sign-in email too, not just a session. */
export function useRemoveRecovery(onRemoved: () => void) {
  const poster = usePosterCodes();
  const [asked, setAsked] = useState(false);
  const [signInCode, setSignInCode] = useState('');
  const [note, setNote] = useState('');
  // The poster's code sheet: open while a code is being typed; closing it keeps the digits.
  const [sheet, setSheet] = useState(false);
  const [refused, setRefused] = useState(false);
  const ask = async () => {
    const result = await apiFetch('/v1/me/recovery-email/change-code', {
      method: 'POST',
      body: {},
    });
    if (result.ok) {
      setAsked(true);
      setSheet(true);
    } else setNote(recoveryCodeRequestWords(result));
  };
  const remove = async () => {
    // With the sheet closed, the button brings it back (the poster only).
    if (poster && !sheet) return setSheet(true);
    setRefused(false);
    const result = await apiFetch('/v1/me/recovery-email/remove', {
      method: 'POST',
      body: { signInCode },
    });
    if (result.ok) onRemoved();
    else {
      setNote(
        result.code === 'CODE_EXPIRED' || result.code === 'SIGN_IN_LOCKED'
          ? recoveryCheckWords(result)
          : 'That code isn’t right or has expired.',
      );
      setRefused(true);
    }
  };
  return {
    poster,
    asked,
    signInCode,
    setSignInCode,
    note,
    setNote,
    sheet,
    setSheet,
    refused,
    setRefused,
    ask,
    remove,
  };
}

/** The second address: reading it, and confirming a new one with a code to it (and to the first, to replace one). */
export function useRecoveryEmail() {
  // After a removal the button and its sheet unmount: focus goes to the line that says it worked.
  const noteRef = useRef<HTMLParagraphElement>(null);
  const [status, setStatus] = useState<RecoveryEmailStatus | null>(null);
  const [round, setRound] = useState(0);
  // Changed on another tab or device (live updates): read again. Not on a resync: settings.
  useLiveEvents(ACCOUNT_CHANGED, async () => setRound((n) => n + 1), {
    resync: false,
  });
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [signInCode, setSignInCode] = useState('');
  const [step, setStep] = useState<'idle' | 'code'>('idle');
  const [note, setNote] = useState('');
  // After a removal, focus goes to the note once the re-read has taken the remove button and its
  // code sheet away: while that modal sheet is still open, focus can't leave it.
  const focusNote = useRef(false);
  useEffect(() => {
    if (!focusNote.current || status?.confirmed !== false) return;
    focusNote.current = false;
    noteRef.current?.focus();
  }, [status]);
  const [busy, setBusy] = useState(false);
  // The poster's code sheet: opens when the codes are sent; closing it keeps the digits.
  const poster = usePosterCodes();
  const [sheet, setSheet] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    void apiFetch<RecoveryEmailStatus>('/v1/me/recovery-email').then(
      (result) => {
        if (result.ok) setStatus(result.data);
      },
    );
  }, [round]);
  const removed = () => {
    setNote('Your recovery email was removed.');
    setRound((n) => n + 1);
    window.dispatchEvent(new Event(RECOVERY_EMAIL_CHANGED));
    focusNote.current = true;
  };
  const replacing = Boolean(status?.confirmed);
  /** `again` sends new codes while they are waited for. */
  const submit = async (event?: FormEvent, again = false) => {
    event?.preventDefault();
    if (busy || !status) return;
    // With the sheet closed, the card's button brings it back (the poster only).
    if (poster && step === 'code' && !sheet) return setSheet(true);
    setBusy(true);
    setNote('');
    setRefused(false);
    try {
      if (step === 'idle' || again) {
        const result = await apiFetch('/v1/me/recovery-email/code', {
          method: 'POST',
          body: { email: address.trim() },
        });
        if (!result.ok) {
          if (again) setRefused(true);
          setNote(recoveryCodeRequestWords(result));
          return;
        }
        if (replacing) {
          const owner = await apiFetch('/v1/me/recovery-email/change-code', {
            method: 'POST',
            body: {},
          });
          if (!owner.ok) {
            if (again) setRefused(true);
            setNote(recoveryCodeRequestWords(owner));
            return;
          }
        }
        setStep('code');
        setSheet(true);
        setNote(
          replacing
            ? 'We sent a code to each address.'
            : `We sent a code to ${address.trim()}.`,
        );
        return;
      }
      const result = await apiFetch('/v1/me/recovery-email', {
        method: 'POST',
        body: {
          email: address.trim(),
          code,
          ...(replacing ? { signInCode } : {}),
        },
      });
      if (result.ok) {
        setStep('idle');
        setAddress('');
        setCode('');
        setSignInCode('');
        setNote('Your recovery email is confirmed.');
        setRound((n) => n + 1);
        window.dispatchEvent(new Event(RECOVERY_EMAIL_CHANGED));
        return true;
      } else if (result.code === 'EMAIL_TAKEN') {
        setStep('idle');
        setCode('');
        setSignInCode('');
        setNote(
          'That address is used by another account. Try a different one.',
        );
      } else if (result.code === 'SAME_AS_SIGN_IN_EMAIL') {
        setStep('idle');
        setNote('Use a different address from your sign-in email.');
      } else {
        setRefused(true);
        setNote(recoveryCheckWords(result, { two: replacing }));
      }
    } finally {
      setBusy(false);
    }
  };
  return {
    noteRef,
    status,
    address,
    setAddress,
    code,
    setCode,
    signInCode,
    setSignInCode,
    step,
    setStep,
    note,
    setNote,
    busy,
    poster,
    sheet,
    setSheet,
    refused,
    setRefused,
    replacing,
    submit,
    removed,
  };
}

/** Changing the sign-in email with a code to the new one, and showing it on the page. */
export function useEmailChange() {
  // With a page, its own read; with none (business sign-up), the login's.
  const recipient = useContext(RecipientContext);
  const login = useContext(AccountContext);
  const profile = recipient?.profile;
  const signInEmail = profile
    ? (profile.email ?? null)
    : (login?.account?.email ?? null);
  const emailVerified = profile
    ? profile.emailVerified
    : (login?.account?.emailVerified ?? false);
  const [email, setEmail] = useState('');
  const [emailNote, setEmailNote] = useState('');
  const [code, setCode] = useState('');
  const [emailStep, setEmailStep] = useState<'idle' | 'code'>('idle');
  // The poster's code sheet: opens when the code is sent; closing it keeps the digits.
  const poster = usePosterCodes();
  const [sheet, setSheet] = useState(false);
  const [refused, setRefused] = useState(false);

  /** `again` sends a new code while one is waited for. */
  const changeEmail = async (event?: FormEvent, again = false) => {
    event?.preventDefault();
    // With the sheet closed, the card's button brings it back (the poster only).
    if (poster && emailStep === 'code' && !sheet) return setSheet(true);
    setRefused(false);
    if (emailStep === 'idle' || again) {
      const result = await apiFetch('/v1/me/email/code', {
        method: 'POST',
        body: { email: email.trim() },
      });
      if (result.ok) {
        setEmailStep('code');
        setSheet(true);
        setEmailNote(`We sent a code to ${email.trim()}.`);
      } else {
        if (again) setRefused(true);
        setEmailNote(
          result.code === 'STAFF_EMAIL_LOCKED'
            ? STAFF_EMAIL_LOCKED_NOTE
            : (codeRequestRefusal(result) ??
                'Check the email address and try again.'),
        );
      }
      return;
    }
    const result = await apiFetch<{ email: string }>('/v1/me/email/confirm', {
      method: 'POST',
      body: { email: email.trim(), code },
    });
    if (result.ok) {
      if (recipient && profile)
        recipient.setProfile({
          ...profile,
          email: result.data.email,
          emailVerified: true,
        });
      else login?.refreshAccount();
      setEmailStep('idle');
      setEmail('');
      setCode('');
      setEmailNote(
        'Your email was changed. We told the old address, and other devices were signed out.',
      );
      return true;
    } else {
      if (result.code === 'EMAIL_TAKEN') {
        setEmailStep('idle');
        setCode('');
      } else setRefused(true);
      setEmailNote(
        result.code === 'EMAIL_TAKEN'
          ? 'That email belongs to another account. Try a different one.'
          : result.code === 'STAFF_EMAIL_LOCKED'
            ? STAFF_EMAIL_LOCKED_NOTE
            : result.code === 'SIGN_IN_LOCKED'
              ? lockedWords()
              : result.code === 'CODE_EXPIRED'
                ? CODE_EXPIRED_WORDS
                : 'That code isn’t right or has expired.',
      );
    }
  };
  const toggleEmailPublic = async (emailPublic: boolean) => {
    const result = await apiFetch<MyProfile>('/v1/me/profile', {
      method: 'PATCH',
      body: { emailPublic },
    });
    if (result.ok) recipient?.setProfile(result.data);
    return result.ok;
  };

  return {
    profile,
    signInEmail,
    emailVerified,
    email,
    setEmail,
    emailNote,
    setEmailNote,
    code,
    setCode,
    emailStep,
    setEmailStep,
    poster,
    sheet,
    setSheet,
    refused,
    setRefused,
    changeEmail,
    toggleEmailPublic,
  };
}

/** Where this account is signed in, and signing the others out. */
export function useDevices() {
  const [sessions, setSessions] = useState<SessionView[] | null>(null);
  const [round, setRound] = useState(0);
  // Changed on another tab or device (live updates): read again. Not on a resync: settings.
  useLiveEvents(ACCOUNT_CHANGED, async () => setRound((n) => n + 1), {
    resync: false,
  });
  useEffect(() => {
    void apiFetch<SessionView[]>('/v1/me/sessions').then((result) => {
      if (result.ok) setSessions(result.data);
    });
  }, [round]);
  const revoke = async (id: string) => {
    const result = await apiFetch(`/v1/me/sessions/${id}`, {
      method: 'DELETE',
    });
    setRound((n) => n + 1);
    return result.ok;
  };
  const others = async () => {
    const result = await apiFetch('/v1/me/sessions/sign-out-others', {
      method: 'POST',
      body: {},
    });
    setRound((n) => n + 1);
    return result.ok;
  };
  return { sessions, revoke, others };
}
