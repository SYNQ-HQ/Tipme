'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, FormEvent, SetStateAction } from 'react';
import type { HandleStatus, MyProfile } from '@tipme/contracts';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { useRecipient } from '@/components/account/recipient-context';
import { useLiveForm } from '@/components/dashboard/use-live-form';
import {
  pickerFailure,
  type PickerOutcome,
} from '@/components/image-picker/image-picker';
import { formatNaira } from '@/lib/demo-amount';
import { PHOTO_LIMIT_BYTES, photoErrors } from '@/lib/photo-errors';
import { freeUsernameChangeOffered } from '@/lib/reset-setup';
import { apiFetch } from '@/lib/session-client';
import { shrinkPhoto } from '@/lib/shrink-photo';
import { STANDARD_TIP_AMOUNTS } from '@/lib/tip-amounts';

// What My page reads and saves, for today's Settings and the redesigned one: one set of rules and
// requests, drawn two ways.

/** Whether the page is live, and turning it on or off. */
export const usePageState = () => usePageStateOf(useRecipient());

/** The same, where the page is handed in: the dashboard's own notice is outside that context. */
export function usePageStateOf({
  profile,
  setProfile,
}: {
  profile: MyProfile;
  setProfile: (profile: MyProfile) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = profile.pageState === 'live';
  // A page TipMe paused can be taken offline but not put back live (the dashboard says why).
  const blocked = profile.suspended && !live;
  const toggle = async () => {
    setBusy(true);
    setError('');
    const result = await apiFetch<MyProfile>('/v1/me/page/state', {
      method: 'PUT',
      body: { state: live ? 'not_live' : 'live' },
    });
    setBusy(false);
    if (result.ok) setProfile(result.data);
    else setError('We couldn’t change that. Please try again.');
    return result.ok;
  };
  return { live, blocked, busy, error, toggle };
}

/** The page’s photo: the positioned square, shrunk and saved, or removed. */
export function usePhoto() {
  const { setProfile } = useRecipient();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  /** The chosen and positioned square, shrunk and sent; nothing is sent before Save. */
  const save = async (picture: Blob): Promise<PickerOutcome> => {
    setBusy(true);
    setError('');
    setDone('');
    // Shrunk here first: a phone photo uploads in seconds instead of timing out.
    const photoFile = await shrinkPhoto(picture);
    if (photoFile.size > PHOTO_LIMIT_BYTES) {
      setBusy(false);
      return { ok: false, message: photoErrors['PAYLOAD_TOO_LARGE']! };
    }
    const result = await apiFetch<MyProfile>('/v1/me/avatar', {
      method: 'PUT',
      file: photoFile,
    });
    setBusy(false);
    if (!result.ok) return pickerFailure(result.code);
    setProfile(result.data);
    setDone('Photo saved.');
    return { ok: true };
  };
  const removePhoto = async () => {
    setBusy(true);
    setError('');
    setDone('');
    const result = await apiFetch<MyProfile>('/v1/me/avatar', {
      method: 'DELETE',
    });
    setBusy(false);
    if (result.ok) {
      setProfile(result.data);
      setDone('Photo removed.');
    } else setError('We couldn’t remove that. Please try again.');
    return result.ok;
  };
  return { busy, error, done, save, removePhoto };
}

const renameErrors: Record<string, string> = {
  HANDLE_TAKEN: 'That username is taken. Please choose another.',
  HANDLE_CHANGE_PRO_REQUIRED: 'Username changes are part of TipMe Pro.',
  HANDLE_CHANGE_LIMIT: 'You’ve used all your username changes.',
  VALIDATION_FAILED:
    'Use 3 to 30 letters, numbers or underscores, with no spaces.',
};

/** Long enough for a slow phone connection; a modal can't wait on a request for ever. */
const HANDLE_REQUEST_TIMEOUT_MS = 15_000;

export const changesLeft = (n: number) =>
  n === 0 ? 'no changes left' : `${n} ${n === 1 ? 'change' : 'changes'} left`;

/**
 * Choosing another username: whether it can be, the check before asking, and the change itself. `id` is
 * the form’s, whose field takes focus on a problem.
 */
export function useHandleChange(id: string) {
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
  // Counts each error, so the same message a second time still moves focus to it.
  const [errorCount, setErrorCount] = useState(0);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const savedMessage = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const closeConfirm = useCallback(() => setConfirming(null), []);
  const wanted = handle.trim().replace(/^@/, '').toLowerCase();

  // Keyboard and screen reader users land on the outcome once the dialog has gone.
  useEffect(() => {
    if (saved) savedMessage.current?.focus();
  }, [saved]);
  // The field, or the heading when the card has just swapped to one with no form.
  useEffect(() => {
    if (errorCount > 0)
      (document.getElementById(`${id}-handle`) ?? heading.current)?.focus();
  }, [errorCount, id]);
  const fail = (message: string) => {
    setError(message);
    setErrorCount((count) => count + 1);
  };

  const type = (value: string) => {
    setHandle(value);
    setSaved(false);
    setError('');
  };

  /** Only asks to confirm a handle that can work; the server still has the last word. */
  const review = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setSaved(false);
    if (wanted.length < 3) {
      fail(renameErrors.VALIDATION_FAILED!);
      return;
    }
    setBusy(true);
    const check = await apiFetch<{ status: HandleStatus }>(
      `/v1/handles/${encodeURIComponent(wanted)}/availability`,
      { timeoutMs: HANDLE_REQUEST_TIMEOUT_MS },
    );
    setBusy(false);
    const status = check.ok ? check.data.status : 'available';
    if (status === 'invalid') fail(renameErrors.VALIDATION_FAILED!);
    else if (
      status === 'reserved' ||
      (status === 'taken' && !previous.includes(wanted))
    )
      fail(renameErrors.HANDLE_TAKEN!);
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
      setSaved(true);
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
    fail(
      renameErrors[result.code] ??
        (fresh?.ok
          ? 'We couldn’t change that. Please try again.'
          : 'We couldn’t tell whether that went through. Reload this page to see your username.'),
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
    saved,
    savedMessage,
    heading,
    busy,
    wanted,
    review,
    save,
  };
}

const nairaText = (minor: string) =>
  new Intl.NumberFormat('en').format(Number(minor) / 100);

/** Whole naira typed by the recipient, as kobo; null when not a whole amount. */
const wholeNairaMinor = (value: string): string | null => {
  const digits = value.trim().replaceAll(',', '');
  return /^\d{1,6}$/.test(digits) ? String(Number(digits) * 100) : null;
};

/** The amounts typed so far that parse, in order and without repeats, as kobo. */
const filledMinor = (presets: string[]): string[] => [
  ...new Set(
    presets
      .filter((value) => value.trim() !== '')
      .map(wholeNairaMinor)
      .filter((minor): minor is string => minor !== null),
  ),
];

/** What the amounts form edits, from the saved amounts. */
function amountsForm(amounts: {
  presetsMinor: string[];
  minMinor: string;
  startMinor?: string | null;
}) {
  return {
    presets: [0, 1, 2, 3].map((i) =>
      amounts.presetsMinor[i] ? nairaText(amounts.presetsMinor[i]) : '',
    ),
    minimum: nairaText(amounts.minMinor),
    // The amount the page starts on, in kobo; null is automatic (the closest to ₦2,000).
    start: amounts.startMinor ?? null,
  };
}

/** The amounts a Pro page offers, its smallest tip and where it starts, saved together. */
export function useTipAmounts() {
  const { profile, setProfile } = useRecipient();
  // An API older than PR-012 sends neither: treat the page as Free with the standard amounts.
  const amounts = profile.tipAmounts ?? STANDARD_TIP_AMOUNTS;
  const pro = profile.plan === 'pro';
  const [form, setForm] = useState(() => amountsForm(amounts));
  const { presets, minimum, start } = form;
  const setPresets = (next: string[]) =>
    setForm((current) => ({ ...current, presets: next }));
  const setMinimum = (value: string) =>
    setForm((current) => ({ ...current, minimum: value }));
  const setStart = (value: string | null) =>
    setForm((current) => ({ ...current, start: value }));
  // Saved elsewhere (another device, or staff turning Pro on): follow it, keep what is being typed.
  const live = useLiveForm(amountsForm(amounts), form, setForm);
  // Which field the problem is in, so the message sits next to it.
  const [error, setError] = useState<{
    field: 'presets' | 'minimum' | 'start';
    text: string;
  } | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  // The amounts the page could start on: the ones typed so far that parse.
  const offered = filledMinor(presets);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaved(false);
    const filled = presets.filter((value) => value.trim() !== '');
    const startMinor = start !== null && offered.includes(start) ? start : null;
    const presetsMinor = filled.map(wholeNairaMinor);
    const minMinor = wholeNairaMinor(minimum);
    if (presetsMinor.length === 0 || presetsMinor.includes(null)) {
      setError({
        field: 'presets',
        text: 'Use whole naira amounts, like 2000 or 2,000.',
      });
      return;
    }
    if (!minMinor) {
      setError({
        field: 'minimum',
        text: 'Use a whole naira amount, like 2000 or 2,000.',
      });
      return;
    }
    setBusy(true);
    const result = await apiFetch<MyProfile>('/v1/me/tip-amounts', {
      method: 'PUT',
      // Sent when there is or was a choice; left out otherwise (the server keeps none), so a page
      // that never chose a start saves as before, even against an API older than the start.
      body:
        startMinor !== null || amounts.startMinor !== undefined
          ? { presetsMinor, minMinor, startMinor }
          : { presetsMinor, minMinor },
    });
    setBusy(false);
    if (result.ok) {
      setProfile(result.data);
      setSaved(true);
      return true;
    }
    if (result.code === 'PRO_REQUIRED')
      setError({
        field: 'presets',
        text: 'Choosing your own amounts is part of TipMe Pro.',
      });
    else if (result.fields?.includes('startMinor'))
      setError({ field: 'start', text: 'Choose one of your own amounts.' });
    else if (result.fields?.includes('minMinor'))
      setError({
        field: 'minimum',
        text: `The smallest tip must be at least ${formatNaira(CURRENT_FEE_POLICY.minTipMinor)}, in whole naira.`,
      });
    else
      setError({
        field: 'presets',
        text: 'Use 1 to 4 different amounts, each at least your smallest tip.',
      });
  };
  const typePreset = (index: number, value: string) => {
    const next = presets.map((v, i) => (i === index ? value : v));
    setPresets(next);
    // A chosen amount that is no longer there moves the choice to automatic, and
    // typing it back does not choose it again.
    if (start !== null && !filledMinor(next).includes(start)) setStart(null);
    setSaved(false);
  };
  const typeMinimum = (value: string) => {
    setMinimum(value);
    setSaved(false);
  };
  const chooseStart = (minor: string | null) => {
    setStart(minor);
    setSaved(false);
  };
  return {
    amounts,
    pro,
    presets,
    minimum,
    start,
    offered,
    live,
    error,
    saved,
    busy,
    typePreset,
    typeMinimum,
    chooseStart,
    save,
  };
}

const fieldLabels: Record<string, string> = {
  displayName: 'Display name',
  role: 'What you do',
  bio: 'Bio',
};

/** What About you edits, before it is saved. */
export const aboutFrom = (profile: MyProfile) => ({
  displayName: profile.displayName,
  role: profile.role ?? '',
  bio: profile.bio ?? '',
  bioPublic: profile.bioPublic,
  phonePublic: profile.phonePublic,
});
export type AboutForm = ReturnType<typeof aboutFrom>;

/** Saving the name, what they do and the bio. `form` is the caller’s, so a preview can follow it. */
export function useAbout(
  form: AboutForm,
  setForm: Dispatch<SetStateAction<AboutForm>>,
) {
  const { profile, setProfile } = useRecipient();
  // Saved elsewhere while this is open: untouched fields follow, what is being typed stays.
  const live = useLiveForm(aboutFrom(profile), form, setForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }));
    setSaved(false);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    const result = await apiFetch<MyProfile>('/v1/me/profile', {
      method: 'PATCH',
      body: {
        displayName: form.displayName,
        role: form.role,
        bio: form.bio,
        bioPublic: form.bioPublic,
        phonePublic: form.phonePublic,
      },
    });
    setBusy(false);
    if (result.ok) {
      setProfile(result.data);
      setSaved(true);
      return true;
    }
    const fields = result.fields ?? [];
    setErrors(
      Object.fromEntries(
        fields.map((field) => [
          field,
          `Check the ${fieldLabels[field]?.toLowerCase() ?? 'value'}.`,
        ]),
      ),
    );
    if (fields.length === 0)
      setErrors({ form: 'We couldn’t save. Please try again.' });
  };

  return { live, errors, saved, busy, set, save };
}
