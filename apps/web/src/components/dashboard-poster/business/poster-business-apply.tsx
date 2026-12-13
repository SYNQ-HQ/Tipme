'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { Button, InputField, Slip, StateLine } from '@tipme/ui';
import { useApplyForm } from '@/app/dashboard/business/apply/use-apply-form';
import { Money } from '@/components/money';
import { businessProPrice } from '@/lib/api-client';
import type { SetupField } from '@/lib/business/setup-form';
import {
  applyChipParts,
  isBusinessApplyPath,
  tentLines,
} from '@/lib/poster-business';
import { Chip } from '../chip';
import { PosterSticker } from '../poster-sticker';
import { Tape } from '../tape';
import { useBusinessMoment } from './moment';
import { QrCode } from './qr-code';

/**
 * The poster Create your business behind the dashboard_poster switch: the reference's #/business
 * create form on the ink scene (SCREENS.md §15), with its live table card. The form is today's
 * (useApplyForm): the same fields, rules, request and answer. Renders nothing off its own path
 * (cacheComponents keeps an earlier route mounted but hidden).
 */
export function PosterBusinessApply() {
  const path = usePathname();
  if (!isBusinessApplyPath(path)) return null;
  return <ApplyPoster />;
}

/** The Business price the server sends (as the dashboard's business band), or null. */
function useBusinessPrice(): string | null {
  const [priceMinor, setPriceMinor] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void businessProPrice().then((result) => {
      if (current && result.ok) setPriceMinor(result.data.amountMinor);
    });
    return () => {
      current = false;
    };
  }, []);
  return priceMinor;
}

function ApplyPoster() {
  const id = useId();
  const {
    emailVerified,
    host,
    form,
    set,
    setSlugTyped,
    errors,
    formError,
    busy,
    made,
    fields,
    done,
    submit,
  } = useApplyForm();
  const chip = applyChipParts(useBusinessPrice());
  const tent = tentLines(form, host);
  // Sent: the stamp "SENT" (not "OPEN": it isn't open until TipMe verifies it) and the moment,
  // once, when the API has answered yes (owner, 13 Dec 2026).
  const { canvasRef, fire } = useBusinessMoment();
  const celebrated = useRef(false);
  useEffect(() => {
    if (!made || celebrated.current) return;
    celebrated.current = true;
    fire();
  }, [made, fire]);

  const field = (
    key: keyof typeof form,
    label: string,
    error: SetupField,
    props: Partial<Parameters<typeof InputField>[0]> = {},
  ) => (
    <InputField
      id={`${id}-${key}`}
      label={label}
      value={form[key]}
      error={errors[error]}
      onChange={(event) => set(key, event.target.value)}
      {...props}
    />
  );

  let body;
  if (!emailVerified)
    body = (
      <Slip
        tone="unsure"
        title="Confirm your email first."
        actions={<Link href="/dashboard/settings">Go to Settings</Link>}
      >
        <p>
          TipMe writes to you there about your business, so your account needs a
          confirmed email before you create one.
        </p>
      </Slip>
    );
  else if (made)
    body = (
      <div ref={done}>
        <Slip
          tone="waiting"
          title={`Thanks. TipMe staff will check ${made.name}’s name, address and contact.`}
          actions={
            <Link href={`/dashboard/business?business=${made.id}`}>
              Go to your business
            </Link>
          }
          data-testid="business-applied"
        >
          <p>Your codes go live once it’s verified.</p>
        </Slip>
      </div>
    );
  else
    body = (
      <>
        <p className="tm-hint">
          Your business uses your own TipMe account. TipMe staff check its name,
          address and contact before its codes go live.
        </p>
        <form
          ref={fields}
          className="business-apply__form dpb-form"
          noValidate
          onSubmit={(event) => void submit(event)}
          aria-describedby={formError ? `${id}-form-error` : undefined}
        >
          <fieldset className="dpb-step">
            <legend>Your business</legend>
            {field('name', 'Business name', 'name', {
              maxLength: 80,
              required: true,
              autoComplete: 'organization',
            })}
            {field('slug', 'Address on TipMe', 'slug', {
              maxLength: 40,
              required: true,
              autoCapitalize: 'none',
              spellCheck: false,
              hint: `${host}/b/${form.slug || 'your-business'}`,
              onChange: (event) => {
                setSlugTyped((t) => ({ ...t, business: true }));
                set('slug', event.target.value.toLowerCase());
              },
            })}
          </fieldset>
          <fieldset className="dpb-step">
            <legend>First location</legend>
            {field('locationName', 'Location name', 'location.name', {
              maxLength: 60,
              required: true,
              placeholder: 'Victoria Island',
            })}
            {field(
              'locationSlug',
              'Location address on TipMe',
              'location.slug',
              {
                maxLength: 30,
                required: true,
                autoCapitalize: 'none',
                spellCheck: false,
                hint: `${host}/b/${form.slug || 'your-business'}/${form.locationSlug || 'location'}`,
                onChange: (event) => {
                  setSlugTyped((t) => ({ ...t, location: true }));
                  set('locationSlug', event.target.value.toLowerCase());
                },
              },
            )}
            {field('address', 'Street address', 'location.address', {
              maxLength: 200,
              required: true,
              autoComplete: 'street-address',
            })}
          </fieldset>
          <fieldset className="dpb-step dpb-contact">
            <legend>Contact for TipMe</legend>
            <p className="tm-hint">
              Only you and TipMe staff see this. Customers never do.
            </p>
            {field('contactName', 'Contact name', 'contactName', {
              maxLength: 80,
              required: true,
              autoComplete: 'name',
            })}
            {field('contactEmail', 'Contact email', 'contactEmail', {
              type: 'email',
              maxLength: 254,
              required: true,
              autoComplete: 'email',
            })}
            {field('contactPhone', 'Contact phone (optional)', 'contactPhone', {
              type: 'tel',
              maxLength: 32,
              autoComplete: 'tel',
            })}
          </fieldset>
          <div className="business-apply__send dpb-send">
            <Button type="submit" variant="continue" disabled={busy}>
              {busy ? 'Sending…' : 'Create business'}
            </Button>
            <StateLine tone="error" id={`${id}-form-error`}>
              {formError}
            </StateLine>
          </div>
        </form>
      </>
    );

  return (
    <div className="dp dpb">
      <canvas ref={canvasRef} className="dpb-burst" aria-hidden="true" />
      <section className="dpb-hd" aria-labelledby="dpb-hi">
        <PosterSticker
          kind="bell"
          style={{ top: '6%', right: '5%', '--sr': '10deg' } as CSSProperties}
        />
        <div className="dp-rl">
          <Chip>
            {chip.lead}
            {chip.price !== null && (
              <>
                {' · Business Pro '}
                <Money minor={chip.price} /> a month
              </>
            )}
          </Chip>
        </div>
        <h1 id="dpb-hi" className="dp-hi dp-rl">
          One QR for each place.
        </h1>
        <div className="dpb-word dp-rl">Open up.</div>
        <p className="dp-say dp-rl">
          Give every location its <em>own code</em>. Tips reach your staff.
        </p>
      </section>
      <div className="dpb-tapegap">
        <Tape
          tone="black"
          angle={-2.2}
          items={[
            { id: 'one', content: 'One QR per place' },
            {
              id: 'staff',
              content: (
                <>
                  <b>Tips reach</b> your staff
                </>
              ),
            },
            { id: 'address', content: `${host}/b/you` },
            { id: 'tents', content: 'Table tents' },
            { id: 'badges', content: 'Staff badges' },
          ]}
        />
      </div>
      <div className="dpb-grid">
        <div className="dpb-c7 dp-rl">
          <div className="dpb-card dpb-create">
            <h2 className="dpb-h2">Create your business</h2>
            {body}
          </div>
        </div>
        <div className="dpb-c5 dp-rr">
          <span className="dpb-mute dpb-tentcap">
            Your first table card (sample)
          </span>
          <div className="dpb-tentwrap">
            <div
              className="dpb-tent dp-paper"
              style={{ transform: 'rotate(2deg)' }}
              data-testid="business-tent"
            >
              <span className="dpb-scan">Scan to tip</span>
              {/* A sample that decodes to nothing, never the typed address: no code goes up
                  before TipMe verifies the business (M12). */}
              <div className="dpb-qrbox">
                <QrCode sample />
                <span className="dpb-sample">Sample</span>
              </div>
              <b>{tent.name}</b>
              <small>{tent.place}</small>
            </div>
            {made && (
              <div
                className="dpb-stampx"
                aria-hidden="true"
                data-testid="business-sent"
              >
                SENT
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
