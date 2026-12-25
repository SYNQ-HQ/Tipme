'use client';
import { useEffect, useState } from 'react';
import {
  campaignPageSchema,
  type CampaignDetail,
  type CampaignPageSettings,
  type CoverDesignChoice,
  type ResolvedCover,
} from '@tipme/contracts';
import { draftFromChoice, draftPreview } from '@/lib/cover-choice';
import { naira } from '@/lib/money';
import { readPrice } from '@/lib/pro-buy';
import { apiFetch } from '@/lib/session-client';

// The campaign page editor's state and its one request, shared by today's Page tab and the
// redesigned one behind dashboard_redesign. Moved out of page-editor.tsx as it was.

const NO_PAGE: CampaignPageSettings = {
  on: false,
  headline: null,
  description: null,
  cover: null,
};

/** A campaign's cover choice in the shape the cover chooser opens from (no photo on campaigns). */
export const asSaved = (choice: CoverDesignChoice) => ({
  ...choice,
  colour: choice.colour ?? null,
  hasPhoto: false,
});

/** The cover a draft shows: null is "Same as page". */
export function coverOf(
  choice: CoverDesignChoice | null,
  handle: string,
): ResolvedCover | null {
  if (!choice) return null;
  return draftPreview(draftFromChoice(asSaved(choice)), handle, 'pro');
}

/** Pro's price as the server sends it ("₦5,000 a month"), read only when `wanted`; else null. */
export function useProPrice(wanted: boolean): string | null {
  const [price, setPrice] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void readPrice().then((state) => {
      if (live && state.kind === 'price')
        setPrice(`${naira(state.price.amountMinor)} a month`);
    });
    return () => {
      live = false;
    };
  }, [wanted]);
  return price;
}

type FieldErrors = Partial<Record<'headline' | 'description' | 'form', string>>;

export function useCampaignPage(
  detail: CampaignDetail,
  onSaved: () => Promise<void> | void,
) {
  const saved = detail.page ?? NO_PAGE;
  const [on, setOn] = useState(saved.on);
  const [headline, setHeadline] = useState(saved.headline ?? '');
  const [description, setDescription] = useState(saved.description ?? '');
  const [cover, setCover] = useState<CoverDesignChoice | null>(saved.cover);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setStatus('');
    const parsed = campaignPageSchema.safeParse({
      on,
      headline,
      description,
      cover,
    });
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'headline' || field === 'description')
          next[field] ??= issue.message;
        else next.form ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    const result = await apiFetch<CampaignPageSettings>(
      `/v1/me/campaigns/${detail.id}/page`,
      { method: 'PUT', body: parsed.data },
    );
    setBusy(false);
    if (result.ok) {
      setHeadline(result.data.headline ?? '');
      setDescription(result.data.description ?? '');
      setCover(result.data.cover);
      setStatus('Saved');
      await onSaved();
      return;
    }
    if (result.code === 'CAMPAIGN_HEADLINE_NAME')
      setErrors({
        headline:
          'Use your own name in the headline, not someone else’s name or username.',
      });
    else if (result.code === 'CAMPAIGN_PRO_REQUIRED')
      setErrors({ form: 'A page for each campaign is part of TipMe Pro.' });
    else if (result.code === 'CAMPAIGN_STOPPED')
      setErrors({
        form: 'This campaign has stopped, so its page can’t change.',
      });
    else setErrors({ form: 'We couldn’t save the page. Please try again.' });
  };

  return {
    locked: detail.pagesAvailable === false,
    stopped: detail.stoppedAt !== null,
    on,
    setOn,
    headline,
    setHeadline,
    description,
    setDescription,
    cover,
    setCover,
    errors,
    status,
    setStatus,
    busy,
    save,
  };
}
