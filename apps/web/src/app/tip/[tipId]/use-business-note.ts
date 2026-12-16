'use client';
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import {
  BUSINESS_NOTE_LIMIT,
  cleanThanksLine,
  hasContactDetails,
  hasLink,
  type BusinessNoteTag,
} from '@tipme/contracts';
import { sendBusinessNote } from '@/lib/business/notes-api';

// PR B5: the optional note about the person after a paid tip made at a business. Its choices,
// checks, sending and skipping, shared by today's block (business-note.tsx) and the poster receipt
// (the public board's R1, 16 Dec 2026), moved out of business-note.tsx unchanged.

/** Skipping hides the block for this receipt, in this tab only. */
export const noteSkipKey = (tipId: string) =>
  `tipme:business-note-skip:${tipId}`;

const noSubscription = () => () => undefined;
function wasSkipped(tipId: string): boolean {
  try {
    return sessionStorage.getItem(noteSkipKey(tipId)) === '1';
  } catch {
    // No session storage: the block simply shows.
    return false;
  }
}

const codePoints = (text: string) => Array.from(text).length;
const TEXT_REFUSED = 'Links, emails and phone numbers can’t be sent.';
const NOTHING = 'Choose what stood out, or write a few words.';

export function useBusinessNote(tipId: string, token: string) {
  const [tags, setTags] = useState<BusinessNoteTag[]>([]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  // Skipped earlier in this tab (session storage), or just now.
  const skippedBefore = useSyncExternalStore(
    noSubscription,
    () => wasSkipped(tipId),
    () => false,
  );
  const [skippedNow, setSkippedNow] = useState(false);
  const skipped = skippedBefore || skippedNow;
  const [error, setError] = useState<{
    field: 'tags' | 'body' | 'form';
    text: string;
  } | null>(null);

  const cleaned = cleanThanksLine(body);
  const count = codePoints(cleaned);
  const toggle = (tag: BusinessNoteTag) => {
    setError(null);
    setTags((current) =>
      current.includes(tag)
        ? current.filter((t) => t !== tag)
        : [...current, tag],
    );
  };
  const skip = () => {
    try {
      sessionStorage.setItem(noteSkipKey(tipId), '1');
    } catch {
      // Hidden for now all the same.
    }
    setSkippedNow(true);
  };
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (tags.length === 0 && cleaned === '') {
      setError({ field: 'tags', text: NOTHING });
      return;
    }
    if (count > BUSINESS_NOTE_LIMIT) {
      setError({
        field: 'body',
        text: `At most ${BUSINESS_NOTE_LIMIT} characters.`,
      });
      return;
    }
    if (cleaned !== '' && (hasLink(cleaned) || hasContactDetails(cleaned))) {
      setError({ field: 'body', text: TEXT_REFUSED });
      return;
    }
    setBusy(true);
    setError(null);
    const result = await sendBusinessNote(tipId, token, {
      tags,
      ...(cleaned ? { body: cleaned } : {}),
    });
    setBusy(false);
    if (result.ok) {
      setSent(true);
      return;
    }
    if (result.code === 'VALIDATION_FAILED' && result.fields?.includes('body'))
      setError({ field: 'body', text: TEXT_REFUSED });
    else if (result.code === 'NOTE_NOT_OPEN')
      setError({
        field: 'form',
        text: 'A note can’t be added to this tip any more. Your tip is unchanged.',
      });
    else if (result.code === 'RATE_LIMITED')
      setError({
        field: 'form',
        text: 'Too many notes from here just now. Try again later.',
      });
    else
      setError({
        field: 'form',
        text: 'Your note wasn’t sent. Check your connection and try again. Your tip is unchanged.',
      });
  };
  /** The words changed: a problem with them goes. */
  const changeBody = (value: string) => {
    setBody(value);
    if (error?.field === 'body') setError(null);
  };

  return {
    tags,
    body,
    busy,
    sent,
    skipped,
    count,
    tagsError: error?.field === 'tags' ? error.text : undefined,
    bodyError: error?.field === 'body' ? error.text : undefined,
    formError: error?.field === 'form' ? error.text : null,
    toggle,
    skip,
    send,
    changeBody,
  };
}
