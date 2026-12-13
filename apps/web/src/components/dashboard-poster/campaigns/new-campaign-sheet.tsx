'use client';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { CampaignRow } from '@tipme/contracts';
import { CAMPAIGN_NAME_MAX } from '@tipme/contracts';
import { useCreateCampaign } from '@/app/dashboard/campaigns/new/use-create-campaign';
import { PosterSheet } from '../poster-sheet';

/**
 * The reference's New campaign sheet (every-screen.html, data-act="newcamp"): name the place, see
 * the link it makes, Create. The request, the checks and every error are today's (the
 * useCreateCampaign hook the New campaign page calls too). The link's ending is the one field the
 * reference lacks: kept, as an input inside the preview line, so a taken ending can be changed.
 */
export function NewCampaignSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (row: CampaignRow) => void;
}) {
  const id = useId();
  // Set once a campaign is made: Create stays off until the sheet has closed (never a second POST).
  const [done, setDone] = useState(false);
  const model = useCreateCampaign((row) => {
    setDone(true);
    onCreated(row);
  });
  const { name, ending, error, busy } = model;
  const field = useRef<HTMLInputElement>(null);
  // PosterSheet (a child) opens the dialog in its own effect, which runs before this one, so the
  // name field takes focus here, after the dialog is open.
  useEffect(() => {
    field.current?.focus();
  }, []);
  const submit = (event: FormEvent) => {
    if (busy || done) {
      event.preventDefault();
      return;
    }
    return model.submit(event);
  };
  return (
    <PosterSheet
      open
      onClose={onClose}
      title="New campaign"
      className="dpc-sheet"
    >
      <form
        aria-label="New campaign"
        className="dpc-form"
        onSubmit={submit}
        noValidate
      >
        <p className="dpc-sub">
          Give each place its own link and QR code, so you can see where tips
          come from.
        </p>
        <div className="dpc-field">
          <label htmlFor={`${id}-name`}>Name it after the place</label>
          <input
            ref={field}
            id={`${id}-name`}
            className="dpc-inp"
            maxLength={CAMPAIGN_NAME_MAX}
            placeholder="Shop counter, Instagram bio, Friday gig…"
            value={name}
            aria-invalid={error?.field === 'name'}
            aria-describedby={
              error?.field === 'name' ? `${id}-name-error` : undefined
            }
            onChange={(e) => model.setName(e.target.value)}
          />
          {error?.field === 'name' && (
            <p className="dpc-error" id={`${id}-name-error`} role="alert">
              {error.text}
            </p>
          )}
        </div>
        <div className="dpc-field">
          <label htmlFor={`${id}-slug`}>Link</label>
          <div className="dpc-linkrow">
            <span aria-hidden="true">{model.prefix}</span>
            <input
              id={`${id}-slug`}
              value={ending}
              maxLength={30}
              autoCapitalize="none"
              spellCheck={false}
              placeholder="…"
              aria-invalid={error?.field === 'slug'}
              aria-describedby={`${id}-slug-hint${error?.field === 'slug' ? ` ${id}-slug-error` : ''}`}
              onChange={(e) => model.setEnding(e.target.value)}
            />
          </div>
          <span className="dpc-hint" id={`${id}-slug-hint`}>
            Made from the name; you can change it. Anyone who gets the link sees
            this part. Letters, numbers and dashes.
          </span>
          {error?.field === 'slug' && (
            <p className="dpc-error" id={`${id}-slug-error`} role="alert">
              {error.text}
            </p>
          )}
        </div>
        {error?.field === 'form' && (
          <p className="dpc-error" role="alert">
            {error.text}
          </p>
        )}
        <button
          type="submit"
          className="dp-pill dp-pill-purple"
          disabled={busy || done || !name.trim()}
        >
          {busy ? 'Creating…' : 'Create campaign'}
        </button>
      </form>
    </PosterSheet>
  );
}
