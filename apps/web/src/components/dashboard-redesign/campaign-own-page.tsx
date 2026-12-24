'use client';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  CAMPAIGN_DESCRIPTION_MAX,
  CAMPAIGN_HEADLINE_MAX,
  type CampaignDetail,
} from '@tipme/contracts';
import { CoverPicker } from '@/app/dashboard/campaigns/[id]/page-editor';
import {
  counterText,
  coverSummary,
} from '@/app/dashboard/campaigns/[id]/page-editor-text';
import {
  coverOf,
  useCampaignPage,
  useProPrice,
} from '@/app/dashboard/campaigns/[id]/use-campaign-page';
import { useRecipient } from '@/components/account/recipient-context';
import { ProfileCover } from '@/components/profile/cover';
import { useOnline } from '@/components/use-online';
import { PLAN_HREF } from '@/lib/pro-buy';

type Model = ReturnType<typeof useCampaignPage>;

/** A campaign's own page: its headline, short description and cover, with a preview beside it. */
export function CampaignOwnPage({
  detail,
  url,
  onSaved,
}: {
  detail: CampaignDetail;
  url: string | null;
  onSaved: () => Promise<void>;
}) {
  const model = useCampaignPage(detail, onSaved);
  const price = useProPrice(model.locked);
  if (model.stopped)
    return (
      <Closed
        title="This campaign has stopped"
        words="Its link opens your main page."
      />
    );
  if (model.locked)
    return (
      <Closed
        title="Give each campaign its own page"
        words={`Its own headline, description and cover for people who open this link. Comes with Pro${price ? `, ${price}` : ''}.`}
      >
        <Link className="dr-btn dr-btn--white dr-btn--small" href={PLAN_HREF}>
          See Pro
        </Link>
      </Closed>
    );
  return (
    <div className="dr-two">
      <PageForm model={model} />
      <Preview model={model} url={url} />
    </div>
  );
}

const Closed = ({
  title,
  words,
  children,
}: {
  title: string;
  words: string;
  children?: ReactNode;
}) => (
  <section className="dr-card">
    <p className="dr-lead">{title}</p>
    <p className="dr-quiet">{words}</p>
    {children && <div className="dr-acts">{children}</div>}
  </section>
);

function PageForm({ model }: { model: Model }) {
  const id = useId();
  const online = useOnline();
  const { profile } = useRecipient();
  const { on, headline, description, cover, errors, busy, setStatus } = model;
  const [covers, setCovers] = useState(false);
  const top = useRef<HTMLInputElement>(null);
  const words = useRef<HTMLTextAreaElement>(null);
  // A refused field takes focus, so its words are read out with it.
  useEffect(() => {
    if (errors.headline) top.current?.focus();
    else if (errors.description) words.current?.focus();
  }, [errors]);
  /** Any change: the button no longer says Saved. */
  const change = (make: () => void) => {
    make();
    setStatus('');
  };
  return (
    <form
      className="dr-panel dr-camp__form"
      aria-label="Its page"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void model.save();
      }}
    >
      <button
        type="button"
        role="switch"
        aria-checked={on}
        className="dr-switch dr-camp__switch"
        onClick={() => change(() => model.setOn(!on))}
      >
        <span>
          Its own page
          <small>Off: this link opens your normal page</small>
        </span>
        <i />
      </button>
      <div hidden={!on}>
        <label className="dr-field" htmlFor={`${id}-headline`}>
          Headline
        </label>
        <input
          id={`${id}-headline`}
          ref={top}
          className="dr-input"
          maxLength={CAMPAIGN_HEADLINE_MAX * 2}
          value={headline}
          disabled={busy}
          aria-invalid={errors.headline ? true : undefined}
          aria-describedby={`${id}-headline-hint ${id}-problem`}
          onChange={(e) => change(() => model.setHeadline(e.target.value))}
        />
        <p id={`${id}-headline-hint`} className="dr-hint">
          {counterText(headline, CAMPAIGN_HEADLINE_MAX)}
        </p>
        <label className="dr-field" htmlFor={`${id}-description`}>
          Short description, if you like
        </label>
        <textarea
          id={`${id}-description`}
          ref={words}
          className="dr-input dr-input--long"
          rows={3}
          maxLength={CAMPAIGN_DESCRIPTION_MAX * 2}
          value={description}
          disabled={busy}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={`${id}-description-hint ${id}-problem`}
          onChange={(e) => change(() => model.setDescription(e.target.value))}
        />
        <p id={`${id}-description-hint`} className="dr-hint">
          {counterText(description, CAMPAIGN_DESCRIPTION_MAX)}. No links.
        </p>
        <div className="dr-camp__cover">
          <span>
            Cover
            <small>{cover ? coverSummary(cover) : 'Same as your page'}</small>
          </span>
          <button
            type="button"
            className="dr-btn dr-btn--quiet dr-btn--small"
            aria-expanded={covers}
            aria-label={covers ? 'Close the covers' : 'Change the cover'}
            onClick={() => setCovers(!covers)}
          >
            {covers ? 'Done' : 'Change'}
          </button>
        </div>
        {covers && (
          <div className="dr-camp__covers">
            <CoverPicker
              value={cover}
              onChange={(next) => change(() => model.setCover(next))}
              handle={profile.handle}
              disabled={busy}
            />
          </div>
        )}
      </div>
      <p id={`${id}-problem`} className="dr-problem" role="alert">
        {errors.headline ?? errors.description ?? errors.form}
      </p>
      <button
        type="submit"
        className="dr-btn dr-btn--purple dr-btn--full"
        disabled={!online}
        aria-busy={busy}
      >
        {!online
          ? 'Save when online'
          : busy
            ? 'Saving…'
            : model.status || 'Save page'}
      </button>
      <span className="sr-only" role="status">
        {model.status}
      </span>
    </form>
  );
}

/** What people who open the link see at the top: a picture of it, not the page. */
function Preview({ model, url }: { model: Model; url: string | null }) {
  const { profile } = useRecipient();
  const { on, headline, description } = model;
  const cover =
    (on ? coverOf(model.cover, profile.handle) : null) ?? profile.cover ?? null;
  return (
    <section className="dr-panel" aria-labelledby="dr-camp-preview">
      <h2 id="dr-camp-preview">Preview</h2>
      <div className="dr-camp__preview">
        <div className="dr-camp__pcover" aria-hidden="true">
          {cover && <ProfileCover cover={cover} sizes="440px" />}
        </div>
        <b>{on ? headline.trim() || 'Your headline' : profile.displayName}</b>
        <p>{on ? description.trim() : (profile.role ?? '')}</p>
        <span className="dr-btn dr-btn--purple dr-btn--full" aria-hidden="true">
          Tip {profile.displayName.split(/\s+/)[0]}
        </span>
      </div>
      {url && (
        <a
          className="dr-panel__link dr-camp__open"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open the link
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </section>
  );
}
