'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId } from 'react';
import { CAMPAIGN_NAME_MAX } from '@tipme/contracts';
import { Button, Card, InputField } from '@tipme/ui';
import { useCreateCampaign } from './use-create-campaign';

export default function NewCampaignPage() {
  const id = useId();
  const router = useRouter();
  const {
    name,
    setName,
    ending,
    setEnding,
    prefix,
    error,
    busy,
    pages,
    submit,
  } = useCreateCampaign((row) => router.push(`/dashboard/campaigns/${row.id}`));

  return (
    <div className="dashboard-section campaign-new">
      <p className="campaign-crumb">
        <Link href="/dashboard/campaigns">Campaigns</Link> / New
      </p>
      <h1>New campaign</h1>
      <p className="tm-hint">
        Give it a name only you will see, and a link ending people will.
      </p>
      <Card>
        <form
          aria-label="New campaign"
          className="campaign-form"
          onSubmit={submit}
          noValidate
        >
          <InputField
            id={`${id}-name`}
            label="Name"
            hint={`Only you see this. Up to ${CAMPAIGN_NAME_MAX} characters.`}
            maxLength={CAMPAIGN_NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            {...(error?.field === 'name' ? { error: error.text } : {})}
          />
          <div className="tm-field">
            <label htmlFor={`${id}-slug`}>Link</label>
            <p id={`${id}-slug-hint`} className="tm-hint">
              Made from the name; you can change it. Anyone who gets the link
              sees this part, so keep it something you’re happy to share.
              Letters, numbers and dashes.
            </p>
            <div className="campaign-slug">
              <span aria-hidden="true">{prefix}</span>
              <input
                id={`${id}-slug`}
                className="tm-input"
                value={ending}
                maxLength={30}
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={error?.field === 'slug'}
                aria-describedby={`${id}-slug-hint${error?.field === 'slug' ? ` ${id}-slug-error` : ''}`}
                onChange={(e) => setEnding(e.target.value)}
              />
            </div>
            {error?.field === 'slug' && (
              <p
                className="tm-field-error"
                id={`${id}-slug-error`}
                role="alert"
              >
                {error.text}
              </p>
            )}
          </div>
          {error?.field === 'form' && (
            <p className="tm-field-error" role="alert">
              {error.text}
            </p>
          )}
          <Button variant="continue" type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create campaign'}
          </Button>
        </form>
      </Card>
      <Card className="campaign-about">
        <h2>What a campaign is, and isn’t</h2>
        <ul>
          {pages ? (
            <li>
              Its own page, if you want one. A goal is tips toward something,
              never a promise; there’s no end date and nothing is refunded.
            </li>
          ) : (
            <>
              <li>
                It is a link to your normal tip page. Supporters see your page
                exactly as always, with no campaign name.
              </li>
              <li>No goal, no target amount, no end date, no stated cause.</li>
            </>
          )}
          <li>
            Stopping a campaign keeps its results; its link then opens your page
            like your usual link, so printed QR codes never break.
          </li>
          <li>
            A link ending can’t be one of TipMe’s own words or another person’s
            username.
          </li>
        </ul>
      </Card>
    </div>
  );
}
