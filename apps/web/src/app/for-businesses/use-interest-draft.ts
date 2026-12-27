import { useState } from 'react';
import type { FormEvent } from 'react';

export const businessContact = 'usetipme@gmail.com';

/**
 * Business interest is a mailto draft to the owner's inbox, not a server submission (DECISION-LOG,
 * 2026-10-27): TipMe stores nothing here, and the visitor sends the email themselves.
 */
export function useInterestDraft() {
  const [email, setEmail] = useState('');
  const [draftUrl, setDraftUrl] = useState('');

  const prepareEmail = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = [
      'Please let me know when TipMe business pages are available.',
      '',
      `My email: ${email.trim()}`,
    ].join('\n');
    const query = new URLSearchParams({
      subject: 'TipMe business pages',
      body,
    });
    setDraftUrl(`mailto:${businessContact}?${query.toString()}`);
  };

  return {
    email,
    setEmail,
    draftUrl,
    clear: () => setDraftUrl(''),
    prepareEmail,
  };
}
