'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
  type ReactNode,
} from 'react';
import {
  embedDefaultLabel,
  type EmbedColour,
  type EmbedStyle,
} from '@tipme/contracts/tip-link';
import type { PublicProfile } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePaymentMode } from '@/components/payment-mode-context';
import { EmbedWidget } from '@/components/embed/embed-widget';
import {
  EmbedBadge,
  EmbedButton,
  nairaLabel,
} from '@/components/embed/embed-pieces';
import { checkoutApiUrl } from '@/lib/api-client';
import { API_ORIGIN, avatarSource } from '@/lib/avatar-source';
import {
  builderErrors,
  builderTag,
  iframeSnippet,
  scriptSnippet,
  tipLink,
  typedNaira,
  type BuilderErrors,
} from '@/lib/developers/embed-snippet';
import { amountOptions } from '@/lib/tip-amounts';
import { profileTippingClosed } from '@/lib/payment-mode';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { DevelopersFrame } from './developers-frame';
import {
  Card,
  DocLink,
  docs,
  Failed,
  Field,
  Head,
  Icon,
  LoadingCard,
  Pill,
  Slip,
  Word,
} from './parts';
import '@/app/embed/embed.css';

// Button & links (public API step 7, board B1, artifact WuaZC9HXBo6ezBisVDKGG3 #/button-links): pick
// a look, see it, copy one thing onto a website. No keys and no test mode: the button opens the real
// tip page. Nothing is saved: the snippet carries every choice.

type Tab = 'script' | 'iframe' | 'link' | 'qr';
const TABS: [Tab, string][] = [
  ['script', 'Script'],
  ['iframe', 'Iframe'],
  ['link', 'Tip link'],
  ['qr', 'QR code'],
];
const STYLES: [EmbedStyle, string][] = [
  ['button', 'Classic button'],
  ['badge', 'Small badge'],
  ['card', 'Inline card'],
];
const COLOURS: [EmbedColour, string, string][] = [
  ['purple', '#7A32F9', 'Purple'],
  ['black', '#0b0b0b', 'Black'],
  ['white', '#ffffff', 'White'],
];
const STYLE_WORDS: Record<EmbedStyle, string> = {
  button: 'classic button',
  badge: 'small badge',
  card: 'inline card',
};

/** Whether the person's page can take a tip now, read as a supporter would see it. */
type PageRead = 'loading' | 'failed' | 'open' | 'closed';

export function ButtonLinksScreen({
  freshCard = false,
}: {
  /** Whether websites show the redesigned card now (public_redesign), as the page read it. */
  freshCard?: boolean;
}) {
  const params = useSearchParams();
  const fromQr = params.get('from') === 'qr';
  const startTab = (TABS.find(([id]) => id === params.get('tab'))?.[0] ??
    'script') as Tab;
  return (
    <DevelopersFrame
      tab="b1"
      testId="developers-button"
      loadingLabel="Loading Button & links"
      failedTitle="Button & links didn’t load."
    >
      {({ sub }) => (
        <Builder
          pre={
            fromQr ? (
              <Link className="dpd-back dp-rv" href="/dashboard/qr">
                <Icon name="back" />
                My QR
              </Link>
            ) : (
              sub
            )
          }
          sub={sub}
          startTab={startTab}
          freshCard={freshCard}
        />
      )}
    </DevelopersFrame>
  );
}

const say = (
  <>
    Put a tip button on <em>any website</em>. No keys and no code on your
    server.
  </>
);

function Builder({
  pre,
  sub,
  startTab,
  freshCard,
}: {
  pre: ReactNode;
  sub: ReactNode;
  startTab: Tab;
  freshCard: boolean;
}) {
  const { profile } = useRecipient();
  const mode = usePaymentMode();
  const live = profile.pageState === 'live' && !profile.suspended;
  const [read, setRead] = useState<PageRead>('loading');
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!live) return;
    let on = true;
    // The public page as a supporter's browser reads it: is it taking tips now?
    void fetch(
      checkoutApiUrl(`/v1/profiles/${encodeURIComponent(profile.handle)}`),
      { cache: 'no-store' },
    )
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const { data } = (await response.json()) as { data: PublicProfile };
        if (!on) return;
        setRead(
          profileTippingClosed(mode, data) || data.acceptingTips === false
            ? 'closed'
            : 'open',
        );
      })
      .catch(() => {
        if (on) setRead('failed');
      });
    return () => {
      on = false;
    };
  }, [live, profile.handle, mode, round]);

  if (!live)
    return (
      <div className="bl-short">
        <Head
          pre={sub}
          chip="Developers"
          big={<Word heading>Not live.</Word>}
          say={
            <>
              A button needs a live tip page. Set yours up and it’s{' '}
              <em>ready in a minute</em>.
            </>
          }
          acts={
            <Pill tone="p" href="/dashboard/settings">
              Set up my page
            </Pill>
          }
          after={
            <DocLink href={docs.button}>Read: tip button and widget</DocLink>
          }
        />
      </div>
    );
  const head = (
    <Head pre={pre} chip="Developers" hi="Button & links" say={say} />
  );
  if (read === 'loading')
    return (
      <>
        {head}
        <LoadingCard label="Loading Button & links" />
      </>
    );
  if (read === 'failed')
    return (
      <>
        {head}
        <Failed
          title="Button & links didn’t load."
          onRetry={() => {
            setRead('loading');
            setRound((n) => n + 1);
          }}
        />
      </>
    );
  return (
    <>
      {head}
      <Make
        closed={read === 'closed'}
        startTab={startTab}
        freshCard={freshCard}
      />
    </>
  );
}

function Make({
  closed,
  startTab,
  freshCard,
}: {
  closed: boolean;
  startTab: Tab;
  freshCard: boolean;
}) {
  const id = useId();
  const { profile } = useRecipient();
  const options = amountOptions(profile.tipAmounts);
  const presets = options.presets.map((p) => p.minor);
  const firstName = embedDefaultLabel(profile.displayName).slice(4);
  const [style, setStyle] = useState<EmbedStyle>('button');
  const [colour, setColour] = useState<EmbedColour>('purple');
  const [label, setLabel] = useState(embedDefaultLabel(profile.displayName));
  const [amounts, setAmounts] = useState<number[]>(presets);
  const [amountText, setAmountText] = useState('');
  const [tagText, setTagText] = useState('');
  const [dark, setDark] = useState(false);
  const [tab, setTab] = useState<Tab>(startTab);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  const errors: BuilderErrors = builderErrors(
    { style, label, amountText, tag: tagText, amountsMinor: amounts },
    { minMinor: options.minMinor },
  );
  const marked = Object.keys(errors).length;
  const chosenAmounts = presets.filter((minor) => amounts.includes(minor));
  const choices = {
    origin,
    handle: profile.handle,
    displayName: profile.displayName,
    style,
    colour,
    label,
    amountsMinor: chosenAmounts,
  };
  const amountNaira = errors.amount ? null : typedNaira(amountText);
  const tag = errors.tag ? null : builderTag(tagText);
  const link = tipLink({
    origin,
    handle: profile.handle,
    amountNaira,
    tag,
  });
  // The QR code counts as a QR scan (src=qr), as My QR's does, unless a tag of its own replaces it.
  const qrLink = tipLink({
    origin,
    handle: profile.handle,
    amountNaira,
    tag: tag ?? 'qr',
  });
  // Copy waits only on the fields this tab's text carries: the snippets never carry the link's
  // amount or tag, and the link never carries the button's words or the card's amounts.
  const blocked =
    tab === 'link' || tab === 'qr'
      ? Boolean(errors.amount || errors.tag)
      : Boolean(errors.label || errors.amounts);
  const text =
    tab === 'script'
      ? scriptSnippet(choices)
      : tab === 'iframe'
        ? iframeSnippet(choices)
        : link;
  const tipHref = `/@${profile.handle}`;
  const shownLabel = label.trim() || embedDefaultLabel(profile.displayName);

  const preview =
    style === 'card' ? (
      <EmbedWidget
        key={chosenAmounts.join(',')}
        style="card"
        colour="purple"
        label={shownLabel}
        handle={profile.handle}
        displayName={profile.displayName}
        firstName={firstName}
        photo={
          profile.avatarPath
            ? (avatarSource(profile.avatarPath, profile.displayName, API_ORIGIN)
                ?.src ?? null)
            : null
        }
        amountsMinor={chosenAmounts.length ? chosenAmounts : presets}
        startMinor={
          (options.defaultMinor !== null &&
          chosenAmounts.includes(options.defaultMinor)
            ? options.defaultMinor
            : chosenAmounts[0]) ?? presets[0]!
        }
        tag={null}
        dark={dark}
        fresh={freshCard}
      />
    ) : style === 'badge' ? (
      <EmbedBadge handle={profile.handle} colour={colour} href={tipHref} />
    ) : (
      <EmbedButton label={shownLabel} colour={colour} href={tipHref} />
    );

  return (
    <>
      {closed && (
        <>
          <Slip
            tone="waiting"
            title="Your page isn’t taking tips right now."
            actions={
              <Pill tone="k" sm href="/dashboard/settings">
                Open my page settings
              </Pill>
            }
          >
            Buttons you’ve already put on websites still show, and say tips are
            paused. They work again as soon as your page does.
          </Slip>
          <div className="dpd-gap" />
        </>
      )}
      {marked > 0 && (
        <p className="dpd-status bad bl-marked" role="alert">
          <Icon name="warn" />
          {marked === 1
            ? 'Check the field marked below.'
            : `Check the ${marked} fields marked below.`}
        </p>
      )}
      <div className="blgrid">
        <div className="blpv">
          <Card label="Preview">
            <div className="blhostbar">
              <b>Preview on a website</b>
              <div
                className="dpd-seg"
                role="group"
                aria-label="Preview background"
              >
                {(['Light site', 'Dark site'] as const).map((word, i) => (
                  <button
                    key={word}
                    type="button"
                    aria-pressed={dark === (i === 1)}
                    onClick={() => setDark(i === 1)}
                  >
                    {word}
                  </button>
                ))}
              </div>
            </div>
            <div
              className={`blhost${dark ? ' dk' : ''}`}
              role="group"
              aria-label={`Preview of the ${STYLE_WORDS[style]} on a ${dark ? 'dark' : 'light'} website`}
            >
              {preview}
            </div>
          </Card>
        </div>
        <div className="blct">
          <Card title="Make your button">
            <div className="bl-form">
              <fieldset className="dpd-fs">
                <legend>Style</legend>
                <div className="blsty" role="group" aria-label="Style">
                  {STYLES.map(([value, word]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={style === value}
                      onClick={() => setStyle(value)}
                    >
                      <span className="bl-mini" aria-hidden="true">
                        {value === 'button' ? (
                          <span className="blmb" />
                        ) : value === 'badge' ? (
                          <span className="blmg" />
                        ) : (
                          <span className="blmc">
                            <i />
                            <i style={{ width: '60%' }} />
                            <i />
                          </span>
                        )}
                      </span>
                      {word}
                    </button>
                  ))}
                </div>
              </fieldset>
              {style === 'button' && (
                <Field
                  id={`${id}-label`}
                  label="Label"
                  hint="Up to 30 characters. Plain words only."
                  error={errors.label}
                >
                  {(control) => (
                    <input
                      {...control}
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                    />
                  )}
                </Field>
              )}
              {style === 'card' ? (
                <fieldset
                  className="dpd-fs"
                  aria-describedby={
                    errors.amounts ? `${id}-amts-err` : `${id}-amts-hint`
                  }
                >
                  <legend>Amounts on the card</legend>
                  <div className="blamts">
                    {presets.map((minor) => (
                      <label key={minor}>
                        <input
                          type="checkbox"
                          checked={amounts.includes(minor)}
                          aria-invalid={Boolean(errors.amounts)}
                          onChange={(e) =>
                            setAmounts((now) =>
                              e.target.checked
                                ? [...now, minor]
                                : now.filter((m) => m !== minor),
                            )
                          }
                        />
                        {nairaLabel(minor)}
                      </label>
                    ))}
                  </div>
                  <div className="dpd-field">
                    {errors.amounts ? (
                      <span id={`${id}-amts-err`} className="dpd-err">
                        <Icon name="warn" />
                        {errors.amounts}
                      </span>
                    ) : (
                      <span id={`${id}-amts-hint`} className="dpd-fhint">
                        Your page’s own amounts. Change them in Page Studio.
                      </span>
                    )}
                  </div>
                </fieldset>
              ) : (
                <fieldset className="dpd-fs">
                  <legend>Colour</legend>
                  <div className="blsw" role="group" aria-label="Colour">
                    {COLOURS.map(([value, hex, word]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={colour === value}
                        aria-label={word}
                        style={{ background: hex }}
                        onClick={() => setColour(value)}
                      />
                    ))}
                  </div>
                </fieldset>
              )}
              <details
                className="dpd-fs bl-more"
                open={tab === 'link' || tab === 'qr' || undefined}
              >
                <summary>For the tip link and QR code</summary>
                <Field
                  id={`${id}-amount`}
                  label="Start on an amount in naira (optional)"
                  hint="The supporter can still change it."
                  error={errors.amount}
                >
                  {(control) => (
                    <input
                      {...control}
                      inputMode="numeric"
                      placeholder={`${nairaLabel(options.minMinor)} or more`}
                      value={amountText}
                      onChange={(e) => setAmountText(e.target.value)}
                    />
                  )}
                </Field>
                <Field
                  id={`${id}-tag`}
                  label="Source tag (optional)"
                  hint="So you can tell which link a tip came from. Letters, numbers and dashes, up to 32. Only you see it."
                  error={errors.tag}
                >
                  {(control) => (
                    <input
                      {...control}
                      placeholder="menu"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={tagText}
                      onChange={(e) => setTagText(e.target.value)}
                    />
                  )}
                </Field>
              </details>
            </div>
          </Card>
        </div>
        <div className="blcp">
          <CopyIt
            tab={tab}
            setTab={setTab}
            text={text}
            link={link}
            qrLink={qrLink}
            amountNaira={amountNaira}
            blocked={blocked}
          />
        </div>
      </div>
    </>
  );
}

const COPIED = 'Copied. Paste it into your site’s HTML.';

const NOTES: Record<Tab, string[]> = {
  script: [
    'If scripts are blocked, the plain link inside still works.',
    'The integrity hash lets browsers refuse a changed file. Copy the whole snippet.',
  ],
  iframe: [
    'For sites that block scripts. The frame can’t take payment: tipping opens TipMe in a new window.',
  ],
  link: ['Anyone can open it. No keys, nothing to install.'],
  qr: [],
};

function CopyIt({
  tab,
  setTab,
  text,
  link,
  qrLink,
  amountNaira,
  blocked,
}: {
  tab: Tab;
  setTab: (tab: Tab) => void;
  text: string;
  link: string;
  qrLink: string;
  amountNaira: number | null;
  blocked: boolean;
}) {
  const id = useId();
  const { profile } = useRecipient();
  const [said, setSaid] = useState<'' | 'copied' | 'by-hand'>('');
  const code = useRef<HTMLElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (said !== 'copied') return;
    const timer = setTimeout(() => setSaid(''), 3000);
    return () => clearTimeout(timer);
  }, [said]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new tab or a changed snippet clears the last copy's words
  useEffect(() => setSaid(''), [tab, text]);
  const svg = useMemo(
    () =>
      tab === 'qr'
        ? paperCodeSvg(
            qrLink,
            paperCode(profile.qrStyle, profile.qrCodeColour ?? null),
          )
        : '',
    [tab, qrLink, profile.qrStyle, profile.qrCodeColour],
  );

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
      setSaid('copied');
    } catch {
      // Refused: select the text so it can be copied by hand.
      const target = code.current;
      if (target) {
        const range = document.createRange();
        range.selectNodeContents(target);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setSaid('by-hand');
    }
  };
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const step =
      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const to =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? TABS.length - 1
          : step
            ? (at + step + TABS.length) % TABS.length
            : null;
    if (to === null) return;
    event.preventDefault();
    setTab(TABS[to]![0]);
    tabs.current[to]?.focus();
  };

  // One button throughout, so focus stays on it: it takes the board's Copied look for 3 seconds,
  // and the status line below says the same words aloud.
  const copyButton = (
    <div className="dpd-btns">
      <button
        type="button"
        className={said === 'copied' ? 'blcopied' : 'dpd-pill p sm'}
        disabled={blocked && said !== 'copied'}
        onClick={() => void copy()}
      >
        <Icon name={said === 'copied' ? 'check' : 'copy'} />
        {said === 'copied' ? COPIED : 'Copy'}
      </button>
    </div>
  );
  let body: ReactNode;
  if (tab === 'qr')
    body = (
      <div className="blqr">
        <div
          className="bl-q"
          role="img"
          aria-label={`QR code for ${qrLink}`}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <div className="bl-t">
          <span className="blurl">{qrLink}</span>
          <p className="dpd-p">
            This code opens your tip page
            {amountNaira !== null ? ` on ${nairaLabel(amountNaira * 100)}` : ''}
            . Style, print or download it in My QR.
          </p>
          <div className="dpd-btns">
            <Pill tone="p" sm href="/dashboard/qr">
              Open in My QR
            </Pill>
          </div>
        </div>
      </div>
    );
  else if (tab === 'link')
    body = (
      <>
        <p
          className="blurl bl-linkp"
          ref={code as RefObject<HTMLParagraphElement>}
        >
          {link}
        </p>
        {copyButton}
        <p className="dpd-hint">
          Works anywhere you can paste a link: a bio, an email, a menu.
        </p>
      </>
    );
  else
    body = (
      <>
        <pre className="dpd-code">
          <code ref={code}>{text}</code>
        </pre>
        {copyButton}
      </>
    );

  return (
    <Card title="Copy it">
      <div className="bltabs" role="tablist" aria-label="What to copy">
        {TABS.map(([value, word], at) => (
          <button
            key={value}
            ref={(node) => {
              tabs.current[at] = node;
            }}
            id={`${id}-tab-${value}`}
            type="button"
            role="tab"
            aria-selected={tab === value}
            aria-controls={`${id}-panel`}
            tabIndex={tab === value ? 0 : -1}
            onClick={() => setTab(value)}
            onKeyDown={(event) => onTabKey(event, at)}
          >
            {word}
          </button>
        ))}
      </div>
      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-${tab}`}
      >
        {body}
        <p className="dpd-status" role="status">
          {said === 'by-hand' ? (
            'Press Ctrl+C (⌘C on a Mac) to copy.'
          ) : said === 'copied' ? (
            <span className="sr-only">{COPIED}</span>
          ) : (
            ''
          )}
        </p>
        {NOTES[tab].length > 0 && (
          <ul className="blnote">
            {NOTES[tab].map((note) => (
              <li key={note}>
                <Icon name="info" />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        )}
        <ul className="blnote">
          <li>
            <Icon name="lock" />
            <span>
              No cookies, no tracking, nothing stored on the visitor’s device.
              Card details are only entered on TipMe’s checkout.
            </span>
          </li>
        </ul>
      </div>
    </Card>
  );
}
