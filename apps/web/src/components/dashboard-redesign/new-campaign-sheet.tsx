'use client';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from 'react';
import { CAMPAIGN_NAME_MAX, type CampaignRow } from '@tipme/contracts';
import { useCreateCampaign } from '@/app/dashboard/campaigns/new/use-create-campaign';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { useOnline } from '@/components/use-online';
import { PLAN_HREF } from '@/lib/pro-buy';
import type { campaignFull } from '@/lib/redesign-campaigns';

const ENDING_MAX = 30;

/** New campaign: name the place, see the link it makes. No room for one says why instead. */
export function NewCampaignSheet({
  full,
  onClose,
  onCreated,
}: {
  full: ReturnType<typeof campaignFull>;
  onClose: () => void;
  onCreated: (row: CampaignRow) => void;
}) {
  // The sheet opens in its own effect. A parent's effect runs after it, so the first field takes
  // focus here, once the sheet is open, and not in the form inside it.
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <PosterSheet
      open
      onClose={onClose}
      title={full ? full.title : 'New campaign'}
    >
      {full ? (
        <>
          <p className="dr-soft">{full.words}</p>
          {full.pro && (
            <Link
              className="dr-btn dr-btn--black dr-btn--full"
              href={PLAN_HREF}
            >
              See Pro
            </Link>
          )}
          <button
            type="button"
            className={`dr-btn dr-btn--full dr-btn--${full.pro ? 'quiet' : 'black'}`}
            onClick={onClose}
          >
            Close
          </button>
        </>
      ) : (
        <CampaignForm onCreated={onCreated} name={first} />
      )}
    </PosterSheet>
  );
}

function CampaignForm({
  onCreated,
  name,
}: {
  onCreated: (row: CampaignRow) => void;
  name: RefObject<HTMLInputElement | null>;
}) {
  const id = useId();
  const online = useOnline();
  // Once one is made, never a second request while the sheet closes.
  const [done, setDone] = useState(false);
  const model = useCreateCampaign((row) => {
    setDone(true);
    onCreated(row);
  });
  const { error, busy } = model;
  const ending = useRef<HTMLInputElement>(null);
  // A refused field takes focus, so its words are read out with it.
  useEffect(() => {
    if (error?.field === 'name') name.current?.focus();
    if (error?.field === 'slug') ending.current?.focus();
  }, [error, name]);
  const submit = (event: FormEvent) => {
    if (busy || done) return event.preventDefault();
    return void model.submit(event);
  };
  return (
    <form aria-label="New campaign" noValidate onSubmit={submit}>
      <p className="dr-soft">Give each place its own link and QR code.</p>
      <label className="dr-field" htmlFor={`${id}-name`}>
        Name it after the place
      </label>
      <input
        id={`${id}-name`}
        ref={name}
        className="dr-input"
        maxLength={CAMPAIGN_NAME_MAX}
        autoComplete="off"
        placeholder="Shop counter, Instagram bio"
        value={model.name}
        aria-invalid={error?.field === 'name' || undefined}
        aria-describedby={`${id}-problem`}
        onChange={(event) => model.setName(event.target.value)}
      />
      <label className="dr-field" htmlFor={`${id}-ending`}>
        Link
      </label>
      <div className="dr-input dr-input--link">
        <span>{model.prefix.replace(/^.*\/(?=@)/, '')}</span>
        <input
          id={`${id}-ending`}
          ref={ending}
          maxLength={ENDING_MAX}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={model.ending}
          aria-invalid={error?.field === 'slug' || undefined}
          aria-describedby={`${id}-hint ${id}-problem`}
          onChange={(event) => model.setEnding(event.target.value)}
        />
      </div>
      <p id={`${id}-hint`} className="dr-hint">
        Made from the name. Anyone who gets the link sees this part.
      </p>
      <p id={`${id}-problem`} className="dr-problem" role="alert">
        {error?.text}
      </p>
      <button
        type="submit"
        className="dr-btn dr-btn--black dr-btn--full"
        disabled={!online}
        aria-busy={busy}
      >
        {!online
          ? 'Create when online'
          : busy || done
            ? 'Creating…'
            : 'Create campaign'}
      </button>
    </form>
  );
}
