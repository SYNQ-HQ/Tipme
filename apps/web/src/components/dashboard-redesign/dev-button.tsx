'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useId, useState, type ReactNode } from 'react';
import type { PublicProfile } from '@tipme/contracts';
import {
  embedDefaultLabel,
  EMBED_LABEL_MAX,
  type EmbedColour,
  type EmbedStyle,
} from '@tipme/contracts/tip-link';
import { useRecipient } from '@/components/account/recipient-context';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import {
  EmbedBadge,
  EmbedButton,
  nairaLabel,
} from '@/components/embed/embed-pieces';
import { EmbedWidget } from '@/components/embed/embed-widget';
import { usePaymentMode } from '@/components/payment-mode-context';
import { checkoutApiUrl } from '@/lib/api-client';
import { API_ORIGIN, avatarSource } from '@/lib/avatar-source';
import {
  builderErrors,
  builderTag,
  iframeSnippet,
  scriptSnippet,
  tipLink,
  typedNaira,
} from '@/lib/developers/embed-snippet';
import { profileTippingClosed } from '@/lib/payment-mode';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import type { SessionResult } from '@/lib/session-client';
import { amountOptions } from '@/lib/tip-amounts';
import { Copyable, Failed, None, useRead, Wait } from './dev-parts';
import { RedesignDevelopers } from './developers';
import { Field, Problem, Words } from './settings-parts';
import '@/app/embed/embed.css';

type How = 'script' | 'iframe' | 'link' | 'qr';
const HOWS: [How, string][] = [
  ['script', 'Script'],
  ['iframe', 'Iframe'],
  ['link', 'Link'],
  ['qr', 'QR code'],
];
const STYLES: [EmbedStyle, string][] = [
  ['button', 'Button'],
  ['badge', 'Badge'],
  ['card', 'Card'],
];
const COLOURS: [EmbedColour, string][] = [
  ['purple', 'Purple'],
  ['black', 'Black'],
  ['white', 'White'],
];
const NOTES: Record<How, string> = {
  script: 'Paste it into your site’s HTML, where the button should go.',
  iframe: 'For sites that don’t allow scripts.',
  link: 'Works anywhere you can paste a link: a bio, an email, a menu.',
  qr: '',
};

/**
 * A tip button for any website. No keys, and no Test: it opens the real tip page. `freshCard`: whether websites show the redesigned card now
 * (public_redesign), as the page read it.
 */
export function DevButton({ freshCard = false }: { freshCard?: boolean }) {
  const params = useSearchParams();
  const asked = HOWS.find(([id]) => id === params.get('tab'))?.[0];
  return (
    <RedesignDevelopers
      tab="button"
      back={
        params.get('from') === 'qr' ? (
          <Link className="dr-setback" href="/dashboard/qr">
            <NavIcon name="chev" />
            My QR
          </Link>
        ) : undefined
      }
    >
      {() => <Ready start={asked ?? 'script'} freshCard={freshCard} />}
    </RedesignDevelopers>
  );
}

/** A button needs a page people can open; whether it takes tips now is read as a supporter would. */
function Ready({ start, freshCard }: { start: How; freshCard: boolean }) {
  const { profile } = useRecipient();
  const live = profile.pageState === 'live' && !profile.suspended;
  if (!live)
    return (
      <None
        title="Your page isn’t open yet"
        words="The button works when people can open your page."
      >
        <Link
          className="dr-btn dr-btn--white dr-btn--small"
          href="/dashboard/settings"
        >
          Go to Settings
        </Link>
      </None>
    );
  return <Paused start={start} handle={profile.handle} freshCard={freshCard} />;
}

function Paused({
  start,
  handle,
  freshCard,
}: {
  start: How;
  handle: string;
  freshCard: boolean;
}) {
  const payments = usePaymentMode();
  const { value, reload } = useRead(
    useCallback(async (): Promise<SessionResult<PublicProfile>> => {
      try {
        const response = await fetch(
          checkoutApiUrl(`/v1/profiles/${encodeURIComponent(handle)}`),
          { cache: 'no-store' },
        );
        if (!response.ok)
          return { ok: false, status: response.status, code: 'FAILED' };
        const { data } = (await response.json()) as { data: PublicProfile };
        return { ok: true, status: response.status, data };
      } catch {
        return { ok: false, status: 0, code: 'NETWORK' };
      }
    }, [handle]),
  );
  if (value.kind === 'loading') return <Wait words="Loading your tip button" />;
  if (value.kind === 'failed')
    return <Failed what="Your tip button" onRetry={reload} />;
  const closed =
    profileTippingClosed(payments, value.data) ||
    value.data.acceptingTips === false;
  return (
    <>
      {closed && (
        <div className="dr-slip dr-dev__slip" role="status">
          <b>Your page isn’t taking tips right now.</b>
          Buttons you’ve added say so, and work again when your page does.
          <div className="dr-acts">
            <Link
              className="dr-btn dr-btn--black dr-btn--small"
              href="/dashboard/settings"
            >
              Go to Settings
            </Link>
          </div>
        </div>
      )}
      <Make start={start} freshCard={freshCard} />
    </>
  );
}

/** One of a few, side by side. */
function Seg<T extends string>({
  label,
  options,
  now,
  onChange,
}: {
  label: string;
  options: [T, string][];
  now: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="dr-seg" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === now}
          onClick={() => onChange(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <>
    <p className="dr-field" aria-hidden="true">
      {title}
    </p>
    {children}
  </>
);

function Make({ start, freshCard }: { start: How; freshCard: boolean }) {
  const id = useId();
  const { profile } = useRecipient();
  const options = amountOptions(profile.tipAmounts);
  const presets = options.presets.map((preset) => preset.minor);
  const usual = embedDefaultLabel(profile.displayName);
  const [style, setStyle] = useState<EmbedStyle>('button');
  const [colour, setColour] = useState<EmbedColour>('purple');
  const [label, setLabel] = useState(usual);
  const [amounts, setAmounts] = useState<number[]>(presets);
  const [startAt, setStartAt] = useState('');
  const [place, setPlace] = useState('');
  const [night, setNight] = useState(false);
  const [how, setHow] = useState<How>(start);
  const origin = window.location.origin;

  const errors = builderErrors(
    { style, label, amountText: startAt, tag: place, amountsMinor: amounts },
    { minMinor: options.minMinor },
  );
  const chosen = presets.filter((minor) => amounts.includes(minor));
  const choices = {
    origin,
    handle: profile.handle,
    displayName: profile.displayName,
    style,
    colour,
    label,
    amountsMinor: chosen,
  };
  const amountNaira = errors.amount ? null : typedNaira(startAt);
  const tag = errors.tag ? null : builderTag(place);
  const linkWith = (tagged: string | null) =>
    tipLink({ origin, handle: profile.handle, amountNaira, tag: tagged });
  // A code counts as a QR scan, as My QR's does, unless the place has a name of its own.
  const qrLink = linkWith(tag ?? 'qr');
  const linked = how === 'link' || how === 'qr';
  // Copying waits only for the fields this one carries.
  const blocked = Boolean(
    linked ? errors.amount || errors.tag : errors.label || errors.amounts,
  );
  const text =
    how === 'script'
      ? scriptSnippet(choices)
      : how === 'iframe'
        ? iframeSnippet(choices)
        : linkWith(tag);
  const svg =
    how === 'qr'
      ? paperCodeSvg(
          qrLink,
          paperCode(profile.qrStyle, profile.qrCodeColour ?? null),
        )
      : '';
  const words = label.trim() || usual;
  const href = `/@${profile.handle}`;
  return (
    <div className="dr-tipbtn">
      <section className="dr-panel" aria-label="Your button">
        <Part title="Style">
          <Seg label="Style" options={STYLES} now={style} onChange={setStyle} />
        </Part>
        {style !== 'card' && (
          <Part title="Colour">
            <Seg
              label="Colour"
              options={COLOURS}
              now={colour}
              onChange={setColour}
            />
          </Part>
        )}
        {style === 'button' && (
          <Field
            label="Words on it"
            maxLength={EMBED_LABEL_MAX}
            autoComplete="off"
            error={errors.label}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        )}
        {style === 'card' && (
          <fieldset
            className="dr-choices dr-dev__choices"
            aria-describedby={`${id}-amounts`}
          >
            <legend>Amounts on it</legend>
            {presets.map((minor) => (
              <label key={minor}>
                <input
                  type="checkbox"
                  checked={amounts.includes(minor)}
                  onChange={(event) =>
                    setAmounts(
                      event.target.checked
                        ? [...amounts, minor]
                        : amounts.filter((one) => one !== minor),
                    )
                  }
                />
                <span className="money">{nairaLabel(minor)}</span>
              </label>
            ))}
            <Problem id={`${id}-amounts`} text={errors.amounts} />
          </fieldset>
        )}
        {linked && (
          <>
            <Field
              label="Start at, in naira, if you like"
              inputMode="numeric"
              autoComplete="off"
              hint="People can still change it."
              error={errors.amount}
              value={startAt}
              onChange={(event) => setStartAt(event.target.value)}
            />
            <Field
              label="Name for this place, if you like"
              maxLength={32}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              placeholder="website"
              hint="So you know where a tip came from. Letters, numbers and dashes."
              error={errors.tag}
              value={place}
              onChange={(event) => setPlace(event.target.value)}
            />
          </>
        )}
      </section>
      <div>
        <section
          className="dr-tipbtn__view"
          data-night={night || undefined}
          aria-label="Preview"
        >
          <button
            type="button"
            aria-label={
              night ? 'See it on a light page' : 'See it on a dark page'
            }
            onClick={() => setNight(!night)}
          >
            <NavIcon name={night ? 'sun' : 'moon'} />
          </button>
          <div inert>
            {style === 'card' ? (
              <EmbedWidget
                key={chosen.join(',')}
                style="card"
                colour="purple"
                label={words}
                handle={profile.handle}
                displayName={profile.displayName}
                firstName={usual.slice('Tip '.length)}
                photo={
                  profile.avatarPath
                    ? (avatarSource(
                        profile.avatarPath,
                        profile.displayName,
                        API_ORIGIN,
                      )?.src ?? null)
                    : null
                }
                amountsMinor={chosen.length ? chosen : presets}
                startMinor={
                  options.defaultMinor !== null &&
                  chosen.includes(options.defaultMinor)
                    ? options.defaultMinor
                    : (chosen[0] ?? presets[0]!)
                }
                tag={null}
                dark={night}
                fresh={freshCard}
              />
            ) : style === 'badge' ? (
              <EmbedBadge handle={profile.handle} colour={colour} href={href} />
            ) : (
              <EmbedButton label={words} colour={colour} href={href} />
            )}
          </div>
        </section>
        <section className="dr-card" aria-label="Add it">
          <Seg
            label="How to add it"
            options={HOWS}
            now={how}
            onChange={setHow}
          />
          {how === 'qr' ? (
            <div className="dr-tipbtn__qr">
              <div
                role="img"
                aria-label={`QR code for ${qrLink}`}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
              <div>
                <p>{qrLink}</p>
                <p className="dr-quiet">
                  {amountNaira === null ? (
                    'It opens your tip page.'
                  ) : (
                    <Words
                      of={`It opens your tip page at ${nairaLabel(amountNaira * 100)}.`}
                    />
                  )}
                </p>
                <div className="dr-acts">
                  <Link
                    className="dr-btn dr-btn--white dr-btn--small"
                    href="/dashboard/qr"
                  >
                    Style or print it in My QR
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <>
              <Copyable
                key={how}
                text={text}
                label={how === 'link' ? 'Copy the link' : 'Copy'}
                disabled={blocked}
              />
              <p className="dr-quiet">{NOTES[how]}</p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
