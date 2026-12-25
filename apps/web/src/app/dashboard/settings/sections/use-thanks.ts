'use client';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  THANKS_LINE_LIMIT,
  cleanThanksLine,
  firstNameOf,
  hasLink,
  shownThanks,
  type MyProfile,
  type ThanksStyle,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { apiFetch } from '@/lib/session-client';

export const LINE_ERROR = 'Keep it to 140 characters, with no links.';
export const PRO_ERROR =
  'Card styles and your signature are part of TipMe Pro.';

/** Code points, as the API and Postgres count them, so an emoji counts once. */
export const lengthOf = (text: string) => Array.from(text).length;

/** The thank-you being written, for today's Settings and the redesigned one. */
export function useThanks() {
  const { profile, setProfile } = useRecipient();
  const stored = profile.thanks;
  const [line, setLine] = useState(stored?.line ?? '');
  const [style, setStyle] = useState<ThanksStyle>(stored?.style ?? 'paper');
  const [signed, setSigned] = useState(stored?.signed ?? false);
  const [error, setError] = useState('');
  // A refusal about the card as a whole (the page left Pro), not about the line.
  const [cardError, setCardError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const pro = profile.plan === 'pro';
  // A page that left Pro keeps its style and signature; they show again on Pro.
  const keptPro =
    Boolean(stored) &&
    !pro &&
    (stored?.style !== 'paper' || Boolean(stored?.signed));
  const firstName = firstNameOf(profile.displayName);
  const cleaned = cleanThanksLine(line);
  const slip = shownThanks({
    line: cleaned || null,
    style,
    signed,
    plan: profile.plan,
    displayName: profile.displayName,
  });
  const edited = () => {
    setSaved(false);
    setError('');
    setCardError('');
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    // The API checks the same rule; checking here keeps the answer next to the field at once.
    if (lengthOf(cleaned) > THANKS_LINE_LIMIT || hasLink(cleaned)) {
      setError(LINE_ERROR);
      field.current?.focus();
      return;
    }
    setError('');
    setCardError('');
    setBusy(true);
    const result = await apiFetch<MyProfile>('/v1/me/thanks', {
      method: 'PUT',
      body: pro
        ? { line: cleaned || null, style, signed }
        : { line: cleaned || null },
    });
    setBusy(false);
    if (result.ok) {
      setProfile(result.data);
      setLine(result.data.thanks?.line ?? '');
      setSaved(true);
      return true;
    }
    if (result.code === 'THANKS_PRO_REQUIRED') {
      // The page left Pro while Settings was open: show it as it is now, so the next save sends
      // the line alone and works. What was chosen stays stored for when the page is Pro again.
      const fresh = await apiFetch<MyProfile>('/v1/me/profile');
      if (fresh.ok) setProfile(fresh.data);
      setCardError(PRO_ERROR);
      return;
    }
    setError(
      result.fields?.includes('line')
        ? LINE_ERROR
        : 'We couldn’t save. Please try again.',
    );
    field.current?.focus();
  };

  return {
    profile,
    stored,
    pro,
    keptPro,
    firstName,
    line,
    setLine,
    style,
    setStyle,
    signed,
    setSigned,
    cleaned,
    slip,
    error,
    cardError,
    saved,
    busy,
    field,
    edited,
    save,
  };
}
