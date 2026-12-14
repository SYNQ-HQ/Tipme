'use client';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CAMPAIGN_SLUG_PATTERN,
  type CampaignList,
  type CampaignRow,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { slugFromName } from '@/lib/campaign-link';
import { apiFetch } from '@/lib/session-client';
import { useOrigin } from '../use-campaigns';

// The New campaign form's state and its one request, shared by today's page and the poster's New
// campaign sheet behind dashboard_poster. Moved out of new-campaign-view.tsx as it was; only what
// happens after a campaign is made is the caller's (`onCreated`).

export type CreateError = {
  field: 'name' | 'slug' | 'form';
  text: string;
} | null;

export function useCreateCampaign(onCreated: (row: CampaignRow) => void) {
  const { profile } = useRecipient();
  const origin = useOrigin();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  // Until the person types an ending of their own, it follows the name.
  const [ownSlug, setOwnSlug] = useState(false);
  const [error, setError] = useState<CreateError>(null);
  const [busy, setBusy] = useState(false);
  // Pro, with campaign pages switched on: a new campaign starts with a page of its own.
  const [pages, setPages] = useState(false);
  useEffect(() => {
    let live = true;
    void apiFetch<CampaignList>('/v1/me/campaigns').then((result) => {
      if (live && result.ok) setPages(result.data.pagesAvailable === true);
    });
    return () => {
      live = false;
    };
  }, []);
  const ending = ownSlug ? slug : slugFromName(name);
  const prefix = `${origin.replace(/^https?:\/\//, '') || 'usetipme.xyz'}/@${profile.handle}/`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError({ field: 'name', text: 'Give the campaign a name.' });
      return;
    }
    if (!CAMPAIGN_SLUG_PATTERN.test(ending)) {
      setError({
        field: 'slug',
        text: 'Use lower-case letters, numbers and dashes, up to 30, not starting or ending with a dash.',
      });
      return;
    }
    setBusy(true);
    const result = await apiFetch<CampaignRow>('/v1/me/campaigns', {
      method: 'POST',
      body: { name: name.trim(), slug: ending },
    });
    setBusy(false);
    if (result.ok) {
      onCreated(result.data);
      return;
    }
    if (
      result.code === 'CAMPAIGN_SLUG_TAKEN' ||
      result.code === 'CAMPAIGN_SLUG_UNAVAILABLE'
    )
      setError({
        field: 'slug',
        text:
          result.code === 'CAMPAIGN_SLUG_TAKEN'
            ? 'You already have a campaign with that link. Try another.'
            : 'That link ending can’t be used. Try another one.',
      });
    else
      setError({
        field: 'form',
        text:
          result.code === 'CAMPAIGN_LIMIT'
            ? 'You’ve used all your campaigns. Stop one to make another.'
            : 'We couldn’t make the campaign. Please try again.',
      });
  };

  return {
    name,
    setName,
    ending,
    setEnding: (value: string) => {
      setOwnSlug(true);
      setSlug(value.toLowerCase());
    },
    prefix,
    error,
    busy,
    pages,
    submit,
  };
}
