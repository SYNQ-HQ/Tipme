'use client';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import {
  AmountChoice,
  Badge,
  Button,
  Card,
  InputField,
  Slip,
  TextareaField,
} from '@tipme/ui';
import { purposeOptions } from '@/lib/tip-purpose';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { DOLLARS_CLOSED } from '@/lib/tip-form-words';
import { TippingOpensSoon } from './tipping-opens-soon';
import { Arrow } from './brand';
import { TipAction } from './tip-action';
import { PROFESSIONAL_WORDS } from './tip-skin-label';
import {
  MESSAGE_LIMIT,
  NAME_LIMIT,
  useAppreciationForm,
  type AppreciationFormOptions,
} from './use-appreciation-form';
import { Money } from '@/components/money';
import { TipAbroadStyles } from './tip-abroad-styles';

export type { TipSkin } from './use-appreciation-form';

const DOLLARS_CLOSED_WORDS = `${DOLLARS_CLOSED}. You can still tip in naira.`;

export function AppreciationForm({
  compact = false,
  pilotNotice,
  barNotice,
  ...settings
}: AppreciationFormOptions & {
  compact?: boolean;
  /** The pilot notice, rendered on the server (null outside live mode): it must be seen before paying, under the button and in the phone's Tip bar. */
  pilotNotice?: ReactNode;
  /**
   * The pilot notice as plain text for the phone's Tip bar, or nothing when it is not shown. The
   * server decides, so the bar never holds an empty slot; it has no test id, so the notice under
   * the button stays the one the page is tested by.
   */
  barNotice?: ReactNode;
}) {
  const {
    recipient,
    handle,
    celebration,
    recognition = false,
    business,
    skin,
    tipWords,
  } = settings;
  const {
    id,
    copy,
    closed,
    options,
    presets,
    layout,
    joining,
    selection,
    custom,
    message,
    noteMayShow,
    payerName,
    purpose,
    remember,
    setRemember,
    recognise,
    error,
    extrasOpen,
    setExtrasOpen,
    messageError,
    nameError,
    notice,
    reachedUs,
    submitting,
    customField,
    firstChoice,
    messageField,
    nameField,
    form,
    onProfile,
    minimumRule,
    amount,
    skinLabel,
    pillAround,
    shown,
    submit,
    belowMinimum,
    minimumHint,
    choosePreset,
    tapPreset,
    chooseTyped,
    tapTyped,
    typedChoiceGroup,
    typeAmount,
    currency,
    chooseCurrency,
    choosePurpose,
    typeMessage,
    typeName,
    chooseNoteMayShow,
    chooseRecognise,
    chooseJoining,
    disclosed,
  } = useAppreciationForm(settings);
  const busy = submitting;
  const abroad = currency === 'USD';
  // Refused because dollar tips closed since the page loaded: trying again can't help, naira can.
  const failed =
    shown.kind !== 'failed'
      ? ''
      : shown.message === DOLLARS_CLOSED
        ? DOLLARS_CLOSED_WORDS
        : shown.message;
  const nairaInstead = failed === DOLLARS_CLOSED_WORDS;
  const tipInNaira = (event: MouseEvent) => {
    // The bar's button turns into the naira tip's own: this press must not also send that tip.
    event.preventDefault();
    const inBar = (event.currentTarget as Element).closest('.tip-bar');
    chooseCurrency('NGN');
    // Pressed anywhere else the button goes with its message, so the keys move to Tip.
    if (!inBar)
      form.current
        ?.querySelector<HTMLElement>('.composer-submit')
        ?.focus({ preventScroll: true });
  };
  const extras = (
    <>
      <div className="tm-field">
        <label htmlFor={`${id}-purpose`}>
          What is this tip for? (optional)
        </label>
        <select
          id={`${id}-purpose`}
          className="tm-input"
          value={purpose}
          disabled={submitting}
          onChange={(event) => choosePurpose(event.currentTarget.value)}
        >
          <option value="">Choose a reason</option>
          {purposeOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <TextareaField
        id={`${id}-message`}
        label="Personal message (optional)"
        maxLength={MESSAGE_LIMIT}
        value={message}
        disabled={submitting}
        ref={messageField}
        onChange={(event) => typeMessage(event.target.value)}
        placeholder="Your work made a difference. Thank you."
        hint={`${message.length}/${MESSAGE_LIMIT} characters. Sent privately with your tip.`}
        error={messageError || undefined}
      />
      {message.trim() && (
        <label className="tip-remember" htmlFor={`${id}-note-may-show`}>
          <input
            id={`${id}-note-may-show`}
            type="checkbox"
            checked={noteMayShow}
            disabled={submitting}
            onChange={(event) => chooseNoteMayShow(event.target.checked)}
          />
          <span>
            {recipient} may show this note on their page
            <small>
              With your name, if you gave one. Without this, your note stays
              private.
            </small>
          </span>
        </label>
      )}
      <InputField
        id={`${id}-name`}
        label="Your name (optional)"
        maxLength={NAME_LIMIT}
        autoComplete="name"
        value={payerName}
        disabled={submitting}
        ref={nameField}
        onChange={(event) => typeName(event.target.value)}
        hint={`Shown to ${recipient} with your tip. Leave it empty to stay anonymous.`}
        error={nameError || undefined}
      />
      {recognition && payerName.trim() && (
        <label className="tip-remember" htmlFor={`${id}-recognise`}>
          <input
            id={`${id}-recognise`}
            type="checkbox"
            checked={recognise}
            disabled={submitting}
            onChange={(event) => chooseRecognise(event.target.checked)}
          />
          <span>
            Let {recipient} recognise me next time
            <small>
              They’ll see that you’ve tipped before, and how often. You can stop
              this from any receipt.
            </small>
          </span>
        </label>
      )}
      <label className="tip-remember" htmlFor={`${id}-remember`}>
        <input
          id={`${id}-remember`}
          type="checkbox"
          checked={remember}
          disabled={submitting}
          onChange={(event) => setRemember(event.target.checked)}
        />
        <span>
          Remember my tips on this phone
          <small>
            Kept only in this browser, so we can celebrate your tips. No amounts
            or messages.
          </small>
        </span>
      </label>
    </>
  );
  // On a person's page a failed quote rides in the Tip bar, which hides while a field has
  // focus and takes a live region with it. So the words are read from one hidden region outside
  // the bar, and the visible copies stay out of the accessibility tree. Try again stays in it.
  const shownOnly = onProfile ? ({ 'aria-hidden': true } as const) : {};
  const quoteArea = (
    <div
      className="tip-quote"
      {...(onProfile ? {} : { 'aria-live': 'polite' })}
    >
      {/* Business release 2 (Q9): the agreed share is told before paying, in words, never by
          colour alone. Only the quote from the server says it. */}
      {disclosed && (
        <p className="tip-quote__share" data-testid="tip-share">
          Of what {recipient} receives, they keep {disclosed.personKeepsPercent}
          % and {disclosed.businessPercent}% goes to {disclosed.businessName}.
        </p>
      )}
      {failed && (
        <div className="tip-quote__failed">
          <p className="tm-field-error" {...shownOnly}>
            {failed}
          </p>
          <Button
            variant="secondary"
            disabled={submitting}
            onClick={
              nairaInstead ? tipInNaira : () => form.current?.requestSubmit()
            }
          >
            {nairaInstead ? 'Tip in naira' : 'Try again'}
          </Button>
        </div>
      )}
    </div>
  );
  if (closed || !copy.payable)
    return (
      <TippingOpensSoon
        announce={closed}
        {...(onProfile ? { handle, name: recipient } : {})}
      />
    );
  const customInput = (
    <InputField
      id={`${id}-custom`}
      className="money"
      label={`Other amount (${options.rangeText})`}
      inputMode="decimal"
      autoComplete="off"
      maxLength={16}
      placeholder={`e.g. ${options.example}`}
      value={selection === 'other' ? custom : ''}
      disabled={submitting}
      ref={customField}
      onChange={(event) => typeAmount(event.target.value)}
      aria-describedby={minimumHint ? `${id}-minimum` : undefined}
      error={selection === 'other' && error ? error : undefined}
      flag={
        belowMinimum
          ? `below ${abroad ? options.symbol : ''}${options.minLabel}`
          : ''
      }
    />
  );
  return (
    <Card
      className={`appreciation-card ${compact ? 'appreciation-card--compact' : ''}`}
    >
      {/* A person's page says its mode once, in the wording beside the Tip button. */}
      {!onProfile && (
        <div className="composer-topline">
          <span className="eyebrow">A little appreciation</span>
          {copy.formBadge && <Badge>{copy.formBadge}</Badge>}
        </div>
      )}
      {/* No browser form restoration: after Back, the controls must match React's state. */}
      <form
        ref={form}
        onSubmit={submit}
        noValidate
        autoComplete="off"
        {...(submitting ? { 'data-submitting': '' } : {})}
        {...(skin ? { 'data-skin': skin } : {})}
      >
        {onProfile ? (
          <h2>
            Tip {recipient}
            {business ? ` at ${business.name}` : ''}
          </h2>
        ) : (
          <>
            <h2>Make {recipient}’s day.</h2>
            <p className="composer-description">
              A small gesture. A very human thank you.
            </p>
          </>
        )}
        <fieldset
          disabled={submitting}
          aria-describedby={`${id}-currency ${error && selection !== 'other' ? `${id}-error` : ''}`}
        >
          <legend className="sr-only">Choose an amount</legend>
          <p id={`${id}-currency`} className="sr-only">
            Amounts are in {abroad ? 'US dollars' : 'NGN'}.
          </p>
          <div className="amount-fit">
            <div
              className="amount-options"
              {...(skin ? typedChoiceGroup : {})}
              style={
                {
                  '--keys-small': layout.small,
                  '--keys-medium': layout.medium,
                  '--keys-large': layout.large,
                } as CSSProperties
              }
            >
              {presets.map((preset, index) => (
                <AmountChoice
                  key={preset.minor}
                  className="money"
                  ref={index === 0 ? firstChoice : undefined}
                  name={`amount-${id}`}
                  value={String(preset.minor)}
                  aria-label={abroad ? undefined : `${preset.label} NGN`}
                  checked={selection === String(preset.minor)}
                  suggested={
                    belowMinimum && preset.minor === options.suggestedMinor
                  }
                  onChange={() => choosePreset(preset.minor)}
                  onClick={() => tapPreset(preset.minor)}
                >
                  {options.symbol}
                  {preset.label}
                </AmountChoice>
              ))}
              {/* A style's fourth choice (§9): it reveals today's Other-amount field. */}
              {skin && (
                <AmountChoice
                  name={`amount-${id}`}
                  value="other"
                  checked={selection === 'other'}
                  onChange={chooseTyped}
                  onClick={tapTyped}
                >
                  Custom
                </AmountChoice>
              )}
            </div>
          </div>
          {error && selection !== 'other' && (
            <p className="tm-field-error" role="alert" id={`${id}-error`}>
              {error}
            </p>
          )}
        </fieldset>
        {skin ? (
          <div className="tip-custom" hidden={selection !== 'other'}>
            {customInput}
          </div>
        ) : (
          customInput
        )}
        {minimumHint && (
          <p id={`${id}-minimum`} className="tm-hint tip-minimum-hint">
            {minimumRule}
          </p>
        )}
        {settings.dollars && (
          <>
            <TipAbroadStyles />
            <p className="tip-abroad">
              <button
                type="button"
                disabled={submitting}
                onClick={() => chooseCurrency(abroad ? 'NGN' : 'USD')}
              >
                {abroad
                  ? 'Pay in naira instead'
                  : 'Card from another country? Pay in dollars'}
              </button>
            </p>
          </>
        )}
        {onProfile ? (
          <p className="tip-quote-live sr-only" aria-live="polite">
            {failed}
          </p>
        ) : (
          quoteArea
        )}
        {celebration && (
          <label className="tip-remember tip-celebrate" htmlFor={`${id}-join`}>
            <input
              id={`${id}-join`}
              type="checkbox"
              checked={joining}
              disabled={submitting}
              onChange={(event) => chooseJoining(event.target.checked)}
            />
            <span>Add to the celebration</span>
          </label>
        )}
        <details
          className="composer-extras"
          open={extrasOpen}
          onToggle={(event) => setExtrasOpen(event.currentTarget.open)}
        >
          <summary
            // The payment moment stays still: nothing opens or closes while a tip starts.
            onClick={(event) => {
              if (submitting) event.preventDefault();
            }}
          >
            Add a message, reason or your name
          </summary>
          <div className="composer-extras__body">{extras}</div>
        </details>
        {/* A fixed bar on a phone's public page (CSS): still this form's one submit button. */}
        <TipAction
          // "You pay exactly this" isn't so in dollars: the payment page adds the card's cost, and says it.
          partner={abroad ? null : copy.formPartner}
          {...(onProfile
            ? {
                quote: quoteArea,
                notice: barNotice ?? copy.formDisclaimer,
              }
            : {})}
        >
          <Button
            className="composer-submit"
            type="submit"
            disabled={busy}
            aria-busy={busy}
            // A Tip carrying a template's wording: Creator drops its decorative chevron on a very
            // narrow page so a long first word fits (ruling T4-a, creator.css).
            {...(skinLabel && tipWords ? { 'data-tip-label': '' } : {})}
            // A template pill showing its label alone still speaks the amount (plan ruling T8):
            // "Support our brand, ₦2,000", the visible words first (label in name).
            {...(!submitting &&
            skinLabel?.text !== undefined &&
            skinLabel.name !== skinLabel.text
              ? { 'aria-label': skinLabel.name }
              : {})}
          >
            {submitting ? (
              'Starting your tip…'
            ) : skinLabel?.lines ? (
              // Creator (addendum §6.5): a heart, the two decided lines, the amount and a chevron.
              // The button is named by exactly the words it shows, both lines and the amount
              // (ruling S-R5, WCAG 2.5.3); the glyphs are decoration. The spaces keep the words
              // apart in the name (a flex container draws none of them).
              <>
                <svg
                  className="tip-skin__heart"
                  viewBox="0 0 24 24"
                  width="24"
                  height="24"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M12 20.5s-7.5-4.6-9.3-9.4C1.5 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.5 3.3 4.3 6.6-1.8 4.8-9.3 9.4-9.3 9.4z" />
                </svg>
                <span className="tip-skin__words">
                  <span className="tip-skin__lines">
                    <span className="tip-skin__line">{skinLabel.lines[0]}</span>{' '}
                    <span className="tip-skin__line tip-skin__line--second">
                      {skinLabel.lines[1]}
                    </span>
                  </span>{' '}
                  {amount ? (
                    <Money
                      minor={amount}
                      currency={currency}
                      code={!onProfile}
                      className="tip-skin__amount"
                      breakAtGroups
                    />
                  ) : null}
                </span>
                <svg
                  className="tip-skin__chevron"
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M9.5 6.5L15 12l-5.5 5.5" />
                </svg>
              </>
            ) : skin === 'professional' && skinLabel ? (
              // Professional (addendum §6.5): "Send a ₦2,000 tip" ("Send a tip" with no valid
              // amount), then a decorative heart. Named by the words it shows (ruling S-R5). A
              // template's pill (§8.1): "label · amount" where it fits, else the label alone,
              // with the amount drawn as C/P draws it (ruling P-13).
              <>
                <span className="tip-skin__words">
                  {skinLabel.text !== undefined ? (
                    pillAround && amount ? (
                      <>
                        {pillAround[0]}
                        <Money
                          minor={amount}
                          currency={currency}
                          code={!onProfile}
                          className="tip-skin__amount"
                          breakAtGroups
                        />
                        {pillAround[1]}
                      </>
                    ) : (
                      skinLabel.text
                    )
                  ) : (
                    <>
                      {PROFESSIONAL_WORDS[0]}{' '}
                      {amount ? (
                        <>
                          <Money
                            minor={amount}
                            currency={currency}
                            code={!onProfile}
                            className="tip-skin__amount"
                            breakAtGroups
                          />{' '}
                        </>
                      ) : null}
                      {PROFESSIONAL_WORDS[1]}
                    </>
                  )}
                </span>
                <svg
                  className="tip-skin__heart"
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M12 20.5s-7.5-4.6-9.3-9.4C1.5 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.5 3.3 4.3 6.6-1.8 4.8-9.3 9.4-9.3 9.4z" />
                </svg>
              </>
            ) : amount ? (
              <span>
                Tip{' '}
                <Money minor={amount} currency={currency} code={!onProfile} />
              </span>
            ) : (
              'Tip'
            )}{' '}
            <Arrow />
          </Button>
        </TipAction>
        {/* A styled page's phone bar (CSS), after the in-page Tip: this form's Tip again, shown
            only once the in-page one has scrolled away (hidden, it leaves the accessibility tree
            too). Its words repeat what the page already says, so they stay out of the tree; a
            failed quote is read from the live region above, and the button becomes Try again,
            as on Classic's bar. */}
        {skin && (
          <div className="tip-bar">
            {failed && (
              <p className="tip-bar__failed" aria-hidden="true">
                {failed}
              </p>
            )}
            {(barNotice ?? copy.formDisclaimer) && (
              <p className="tip-bar__notice" aria-hidden="true">
                {barNotice ?? copy.formDisclaimer}
              </p>
            )}
            <button
              type="submit"
              className="tip-bar__button"
              disabled={busy}
              aria-busy={busy}
              onClick={nairaInstead ? tipInNaira : undefined}
            >
              {submitting ? (
                'Starting your tip…'
              ) : nairaInstead ? (
                'Tip in naira'
              ) : failed ? (
                'Try again'
              ) : amount ? (
                <span>
                  Tip <Money minor={amount} currency={currency} />
                </span>
              ) : (
                'Tip'
              )}
            </button>
          </div>
        )}
        {/* After Tip, so it comes out from under the button that was pressed. */}
        {notice && (
          <Slip
            tone="error"
            stamp={'Not\nsent'}
            title="Not sent yet"
            // tipDropped says it itself; the offline words don't, and nothing was sent.
            safe={
              reachedUs || notice === CONNECTION_COPY.tipDropped
                ? undefined
                : 'You haven’t paid anything.'
            }
            actions={
              notice === DOLLARS_CLOSED ? (
                <Button variant="continue" disabled={busy} onClick={tipInNaira}>
                  Tip in naira
                </Button>
              ) : (
                <Button
                  variant="continue"
                  disabled={busy}
                  onClick={() => form.current?.requestSubmit()}
                >
                  Try again
                </Button>
              )
            }
          >
            {notice === DOLLARS_CLOSED ? DOLLARS_CLOSED_WORDS : notice}
          </Slip>
        )}
        {(pilotNotice || copy.formDisclaimer) && (
          <p className="composer-disclaimer">
            {/* The mode wording: on a phone with the Tip bar, the bar carries it and CSS removes this
                copy, so it is seen and read once. A block of its own; outside live mode the pilot
                notice renders nothing, so no break after it. */}
            <span className="composer-disclaimer__mode">
              {pilotNotice}
              {copy.formDisclaimer && <>{copy.formDisclaimer}</>}
            </span>
          </p>
        )}
        {onProfile && !abroad && copy.formTrust && (
          <p className="composer-trust">{copy.formTrust}</p>
        )}
      </form>
    </Card>
  );
}
