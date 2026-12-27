'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { GIVING_ORG_TYPES, type GivingOrgType } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import type { SectionProps } from '@/app/dashboard/giving/giving-shell';
import {
  useGivingImage,
  useGivingProfile,
  type ProfileDraft,
} from '@/app/dashboard/giving/sections/use-giving-profile';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { useOnline } from '@/components/use-online';
import { profileWords } from '@/lib/redesign-giving-details';
import { whyNot } from '@/lib/redesign-giving-start';
import { AddressField } from './business-parts';
import { LinesField } from './dev-parts';
import { Pair } from './parts';
import { Field, Problem, SetSheet } from './settings-parts';

const { types: TYPES, checkFields: CHECK_FIELDS } = GIVING_COPY.setup;
type Say = (words: string) => void;
type Picture = 'logo' | 'cover';

/**
 * The page's pictures, its name and words, and who TipMe writes to, inside Details (batch 10,
 * approved 27 Dec 2026). The uploads, the save, who may rename and when are today's
 * (use-giving-profile.ts). What TipMe has checked shows as lines, not boxes that can't be typed in.
 */
export function GivingProfile({
  say,
  ...props
}: SectionProps & {
  say: Say;
}) {
  const { organisation } = props;
  const {
    id,
    pending,
    canRename,
    draft,
    setDraft,
    errors,
    line,
    busy,
    host,
    save,
  } = useGivingProfile(props);
  const online = useOnline();
  const logo = useGivingImage({ ...props, kind: 'logo' });
  const cover = useGivingImage({ ...props, kind: 'cover' });
  const [changing, setChanging] = useState<Picture | null>(null);

  const form = useRef<HTMLFormElement>(null);
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (refused)
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], .dr-profile__said')
        ?.focus();
  }, [refused]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (await save(event)) say('Saved');
    else setRefused((n) => n + 1);
  };
  // Marked beside its own field, a refusal needs no line of its own.
  const failed =
    line.tone === 'error' && line.text !== CHECK_FIELDS ? line.text : '';

  const field = (key: Exclude<keyof ProfileDraft, 'type'>) => ({
    value: draft[key],
    error: profileWords(key, errors[key]),
    onChange: (event: { target: { value: string } }) =>
      setDraft((was) => ({ ...was, [key]: event.target.value })),
  });
  const pictures = { logo, cover };
  return (
    <>
      <form
        ref={form}
        className="dr-panel dr-give__form dr-profile"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <div className="dr-pics">
          <div className="dr-pics__cover">
            {cover.shown && (
              // A private blob of the stored cover: the optimiser has no part in it.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cover.shown} alt="" />
            )}
          </div>
          <div className="dr-pics__row">
            <BusinessLogoTile
              name={organisation.name}
              src={logo.shown}
              className="dr-pics__logo"
            />
            <div className="dr-pics__acts">
              {(['logo', 'cover'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="dr-btn dr-btn--quiet dr-btn--small"
                  onClick={() => setChanging(kind)}
                >
                  {pictures[kind].key ? `Change ${kind}` : `Add a ${kind}`}
                </button>
              ))}
            </div>
          </div>
          <p className="dr-hint">JPEG, PNG or WebP, up to 5 MB each.</p>
        </div>

        <div role="group" aria-label="Your organisation">
          {canRename ? (
            <>
              <Field label="Name" maxLength={80} required {...field('name')} />
              <AddressField
                label="Address on TipMe"
                before={`${host}/give/`}
                maxLength={40}
                required
                hint="You can change these until TipMe verifies you."
                {...field('slug')}
              />
              <label className="dr-field" htmlFor={`${id}-type`}>
                Kind of organisation
              </label>
              <select
                id={`${id}-type`}
                className="dr-input"
                value={draft.type}
                onChange={(event) =>
                  setDraft((was) => ({
                    ...was,
                    type: event.target.value as GivingOrgType,
                  }))
                }
              >
                {GIVING_ORG_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {TYPES[type]}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <>
              <dl className="dr-pairs">
                <Pair label="Name">{organisation.name}</Pair>
                <Pair label="Address">
                  {host}/give/{organisation.slug}
                </Pair>
                <Pair label="Kind">{TYPES[organisation.type]}</Pair>
              </dl>
              <p className="dr-hint">
                {pending ? (
                  'Only the owner can change these.'
                ) : (
                  <>
                    TipMe checked these.{' '}
                    <Link className="dr-inline" href="/dashboard/help">
                      Ask TipMe
                    </Link>{' '}
                    to change your name or kind. The address stays, so printed
                    codes keep working.
                  </>
                )}
              </p>
            </>
          )}
          <LinesField
            label="About, if you like"
            rows={3}
            maxLength={500}
            autoCapitalize="sentences"
            spellCheck
            hint="A line or two people read on your page."
            {...field('description')}
          />
        </div>

        <div role="group" aria-labelledby={`${id}-contact`}>
          <h3 id={`${id}-contact`} className="dr-seth">
            Contact for TipMe
          </h3>
          <p className="dr-soft">People who give don’t see this.</p>
          <Field
            label="Name"
            maxLength={80}
            required
            autoComplete="name"
            {...field('contactName')}
          />
          <Field
            label="Email"
            type="email"
            maxLength={254}
            required
            autoComplete="email"
            {...field('contactEmail')}
          />
          <Field
            label="Phone, if you like"
            type="tel"
            maxLength={32}
            autoComplete="tel"
            {...field('contactPhone')}
          />
        </div>
        <div className="dr-profile__said" tabIndex={-1}>
          <Problem text={failed && `We couldn’t save it. ${whyNot(failed)}`} />
        </div>
        <button
          type="submit"
          className="dr-btn dr-btn--purple"
          aria-busy={busy}
          disabled={!online}
        >
          Save
        </button>
      </form>
      {changing && (
        <PictureSheet
          key={changing}
          kind={changing}
          name={organisation.name}
          image={pictures[changing]}
          say={say}
          onClose={() => setChanging(null)}
        />
      )}
    </>
  );
}

/** Choosing a picture, and what of it shows: today's picker and its checks, in this design's sheet. */
function PictureSheet({
  kind,
  name,
  image: { key, shown, busy, save },
  say,
  onClose,
}: {
  kind: Picture;
  name: string;
  image: ReturnType<typeof useGivingImage>;
  say: Say;
  onClose: () => void;
}) {
  return (
    <SetSheet title={`Your ${kind}`} busy={busy} onClose={onClose}>
      <div
        className="dr-stu__picker dr-pics__pick"
        data-photo={key ? '' : undefined}
      >
        <ImagePicker
          kind={kind}
          hasImage={Boolean(key)}
          tile={
            kind === 'logo' ? (
              <BusinessLogoTile
                name={name}
                src={shown}
                className="image-picker__logo"
              />
            ) : (
              shown && (
                // A private blob of the stored cover: the optimiser has no part in it.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={shown}
                  alt=""
                  className="giving-profile__cover-image"
                />
              )
            )
          }
          limits="JPEG, PNG or WebP, up to 5 MB. TipMe removes hidden details, such as where it was taken."
          onSave={async (picture) => {
            const saved = await save(picture);
            if (saved.ok) {
              say(kind === 'logo' ? 'Logo saved' : 'Cover saved');
              onClose();
            }
            return saved;
          }}
          disabled={busy}
          keepAlpha={kind === 'logo'}
        />
      </div>
    </SetSheet>
  );
}
