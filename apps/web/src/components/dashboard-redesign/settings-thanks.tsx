'use client';
import Link from 'next/link';
import { useId, type FormEvent } from 'react';
import { THANKS_LINE_LIMIT, THANKS_STYLES } from '@tipme/contracts';
import {
  lengthOf,
  type useThanks,
} from '@/app/dashboard/settings/sections/use-thanks';
import { PRO } from '@/lib/dashboard-nav';
import { Main, Problem, Switch } from './settings-parts';

const STYLE_NAMES = { paper: 'Paper', violet: 'Violet', night: 'Night' };

/** What everyone reads right after they tip, and how it will look. */
export function SettingsThanks({
  thanks,
  say,
}: {
  thanks: ReturnType<typeof useThanks>;
  say: (words: string) => void;
}) {
  const id = useId();
  const {
    stored,
    pro,
    keptPro,
    firstName,
    slip,
    cleaned,
    line,
    setLine,
    style,
    setStyle,
    signed,
    setSigned,
    field,
    error,
    cardError,
    busy,
    edited,
    save,
  } = thanks;
  if (!stored) return null;
  const submit = async (event: FormEvent) => {
    if (busy) return event.preventDefault();
    if (await save(event)) say('Thank-you saved');
  };
  return (
    <div className="dr-two">
      <form
        className="dr-panel"
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <h2>Your thank-you</h2>
        <p className="dr-soft">Everyone reads this right after they tip you.</p>
        <label className="dr-field" htmlFor={`${id}-line`}>
          Message
        </label>
        <textarea
          id={`${id}-line`}
          ref={field}
          className="dr-input dr-input--long"
          value={line}
          placeholder="Thank you for backing my work."
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-count ${id}-problem`}
          onChange={(event) => {
            setLine(event.target.value);
            edited();
          }}
        />
        <p id={`${id}-count`} className="dr-hint">
          {lengthOf(cleaned)} of {THANKS_LINE_LIMIT}. No links.
        </p>
        <Problem id={`${id}-problem`} text={error} />
        {pro ? (
          <>
            <fieldset className="dr-styles">
              <legend>Card style</legend>
              <div className="dr-seg">
                {THANKS_STYLES.map((each) => (
                  <button
                    key={each}
                    type="button"
                    aria-pressed={style === each}
                    onClick={() => {
                      setStyle(each);
                      edited();
                    }}
                  >
                    {STYLE_NAMES[each]}
                  </button>
                ))}
              </div>
            </fieldset>
            <Switch
              title={`Sign it “${firstName}”`}
              on={signed}
              onChange={(on) => {
                setSigned(on);
                edited();
              }}
            />
          </>
        ) : (
          <p className="dr-soft">
            {keptPro
              ? 'Your card style and signature are kept for when you’re back on Pro.'
              : 'Card styles and your signature come with Pro.'}{' '}
            <Link className="dr-panel__link" href={PRO}>
              See Pro
            </Link>
          </p>
        )}
        {cardError && (
          <Problem text="Your page is on Free now, so the card style wasn’t saved. Save again to keep your message." />
        )}
        <Main busy={busy}>Save thank-you</Main>
      </form>
      <figure className="dr-ty" data-style={slip?.style ?? 'paper'}>
        <figcaption>What supporters see</figcaption>
        <p>{slip?.line ?? `${firstName} got your tip.`}</p>
        {slip?.signature && <b>{slip.signature}</b>}
        {!slip && <small>Without a message, they only see this line.</small>}
      </figure>
    </div>
  );
}
