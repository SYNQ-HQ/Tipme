'use client';
import Link from 'next/link';
import { useId } from 'react';
import type { JSX } from 'react';
import {
  THANKS_LINE_LIMIT,
  THANKS_STYLES,
  type ThanksStyle,
} from '@tipme/contracts';
import { Button, Card, Slip, TextareaField } from '@tipme/ui';
import { ThanksSlip } from '@/components/thanks-slip';
import { SettingsChapter } from './section';
import { lengthOf, PRO_ERROR, useThanks } from './use-thanks';

// Make it yours (ProCustomise board): what a page can shape about what supporters meet.

const STYLE_NAMES: Record<ThanksStyle, string> = {
  paper: 'Paper',
  violet: 'Violet',
  night: 'Night',
};
/**
 * The thank-you line a supporter reads on their receipt right after paying. Free: the line. Pro:
 * also the card style and a signature. What the API resolved decides the plan; the web only
 * shows it. An older API sends no `thanks`, so there is no card.
 */
export function ThanksSettings({ title }: { title: string }) {
  const id = useId();
  const {
    profile,
    stored,
    pro,
    keptPro,
    firstName,
    line,
    setLine,
    style,
    setStyle,
    signed,
    setSigned,
    cleaned,
    slip,
    error,
    cardError,
    saved,
    busy,
    field,
    edited,
    save,
  } = useThanks();
  if (!stored) return null;
  return (
    <Card id="thanks" className="settings-section miy-thanks">
      <h3>{title}</h3>
      <p className="tm-hint">
        A line every supporter reads right after paying, in your words.
      </p>
      <div className="miy-thanks__body">
        <form className="settings-form" onSubmit={save} noValidate>
          <TextareaField
            id={`${id}-line`}
            ref={field}
            label="Your thank-you line"
            value={line}
            onChange={(event) => {
              setLine(event.target.value);
              edited();
            }}
            placeholder="Thank you for backing my channel."
            hint={`${lengthOf(cleaned)} of ${THANKS_LINE_LIMIT}. Supporters read it on their receipt right after paying. No links.`}
            error={error || undefined}
          />
          {pro ? (
            <>
              <fieldset className="miy-styles">
                <legend>Card style</legend>
                {THANKS_STYLES.map((value) => (
                  <label
                    key={value}
                    className="miy-style"
                    htmlFor={`${id}-style-${value}`}
                  >
                    <input
                      id={`${id}-style-${value}`}
                      type="radio"
                      name={`${id}-style`}
                      value={value}
                      checked={style === value}
                      onChange={() => {
                        setStyle(value);
                        edited();
                      }}
                    />
                    <span className="miy-style__swatch" data-style={value} />
                    <span>{STYLE_NAMES[value]}</span>
                  </label>
                ))}
              </fieldset>
              <label className="tip-remember" htmlFor={`${id}-signed`}>
                <input
                  id={`${id}-signed`}
                  type="checkbox"
                  checked={signed}
                  onChange={(event) => {
                    setSigned(event.target.checked);
                    edited();
                  }}
                />
                <span>Sign it “{firstName}”</span>
              </label>
            </>
          ) : (
            <>
              <p className="tm-hint">
                {PRO_ERROR} <Link href="#plan">See Plan</Link>
              </p>
              {keptPro && (
                <p className="tm-hint">
                  Your card style and signature are kept for when your page is
                  Pro again.
                </p>
              )}
            </>
          )}
          {cardError && (
            <Slip tone="error" title="Not saved">
              {cardError} Your page is on the Free plan now, so save again to
              keep your line.
            </Slip>
          )}
          <Button type="submit" disabled={busy} aria-busy={busy}>
            Save thank-you
          </Button>
          <p role="status" className="settings-saved">
            {saved ? 'Saved' : ''}
          </p>
        </form>
        <aside className="miy-receipt" aria-labelledby={`${id}-receipt`}>
          <p id={`${id}-receipt`} className="miy-receipt__label">
            The supporter’s receipt
          </p>
          <p className="miy-receipt__heading">
            {profile.displayName} got your tip.
          </p>
          {slip ? (
            <ThanksSlip slip={slip} />
          ) : (
            <p className="miy-receipt__empty">
              Without a line, the receipt shows only this heading.
            </p>
          )}
        </aside>
      </div>
    </Card>
  );
}

/** What already makes a page its own, elsewhere in TipMe. No controls and no price here. */
export function AlreadyYours({ title }: { title: string }) {
  return (
    <Card id="already-yours" className="settings-section">
      <h3>{title}</h3>
      <ul className="settings-list">
        <li>
          <Link href="#cover">Your cover</Link>: a design in your colour, your
          own photo, or a cover that moves. Free has three animated covers that
          play once; Pro adds every one, in any colour, with a slow loop.
        </li>
        <li>
          <Link href="/dashboard/qr">QR designs and print formats</Link>: the
          standard looks on Free, and more designs and formats on Pro.
        </li>
        <li>
          <Link href="#tip-amounts">Your tip amounts</Link>: the amounts on your
          page, the smallest tip and the one your page starts on, on Pro.
        </li>
      </ul>
    </Card>
  );
}

type Part = {
  id: string;
  title: string;
  Card: (props: { title: string }) => JSX.Element | null;
  needs?: 'pro';
};

/*
 * The chapter's parts, in order. Slots for later, so nothing else in the chapter changes:
 * - PR D adds { id: 'colour', title: 'Your colour', Card: AccentSettings, needs: 'pro' } and
 *   { id: 'pinned', title: 'A pinned note', Card: PinnedNoteSettings, needs: 'pro' } after 'thanks'.
 * - "Tip sound" and "When a tip lands" go between 'pinned' and 'more'. Live updates puts the
 *   "Sound for new tips" switch in Notifications; when the picker lands, decide whether it stays
 *   there (the card links to it) or moves here, so it never appears twice. The picker needs
 *   profiles.tip_sound_choice text NULL, and celebrations profiles.tip_celebration text NULL; a
 *   Pro-only choice reads as the Free default on Free.
 * - The animated cover is in AlreadyYours, so 'more' has the board's title.
 */
export const MAKE_IT_YOURS_PARTS: readonly Part[] = [
  { id: 'thanks', title: 'Your thank-you', Card: ThanksSettings },
  {
    id: 'more',
    title: 'Covers that move, QR codes that are yours',
    Card: AlreadyYours,
  },
];

export function MakeItYoursSection() {
  return (
    <SettingsChapter id="yours">
      {MAKE_IT_YOURS_PARTS.map(({ id, title, Card: PartCard }) => (
        <PartCard key={id} title={title} />
      ))}
    </SettingsChapter>
  );
}
