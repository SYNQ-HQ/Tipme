'use client';
import {
  useEffect,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { InputField } from '@tipme/ui';
import { Money } from '@/components/money';
import {
  MESSAGE_LIMIT,
  NAME_LIMIT,
  useAppreciationForm,
  type AppreciationFormOptions,
} from '@/components/use-appreciation-form';
import { bpsToPercent } from '@/lib/fee-percent';
import { START_UNKNOWN } from '@/lib/tip-form-words';
import { purposeOptions } from '@/lib/tip-purpose';
import { PubButton, PubNote } from './pub-parts';
import { TipsOpenSoon } from './tips-open-soon';
import { tipTrouble } from './tip-trouble';

/** How long TipMe gets to find out what became of a payment before the person can ask again. */
const CHECK_AFTER_MS = 3 * 60_000;

/** A tick box with its words, and a quieter line under them. */
export function Tick({
  label,
  small,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  small?: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="pub-tick">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {label}
        {small && <small>{small}</small>}
      </span>
    </label>
  );
}

/**
 * The redesigned tip form (approved on the review board, 25 Dec 2026): what someone wants to say
 * comes first, then the amount. It only draws: every amount, check and step of sending is
 * useAppreciationForm's, the same as today's form.
 */
export function TipForm({
  pilotNotice,
  refundFeeBps,
  ...settings
}: Omit<AppreciationFormOptions, 'skin' | 'tipWords' | 'surface'> & {
  /** Rendered on the server; nothing outside live mode. It must be seen before paying. */
  pilotNotice?: ReactNode;
  /** The fee TipMe keeps if the tip is refunded, when the tip isn't paid on TipMe's own page. */
  refundFeeBps?: number | undefined;
}) {
  const { recipient, handle, celebration, recognition, business } = settings;
  const {
    id,
    copy,
    closed,
    options,
    presets,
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
    messageError,
    nameError,
    notice,
    submitting,
    customField,
    firstChoice,
    messageField,
    nameField,
    form,
    amount,
    shown,
    submit,
    belowMinimum,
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
  } = useAppreciationForm({ ...settings, surface: 'profile' });
  const unknown = !submitting && notice === START_UNKNOWN;
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!unknown) return;
    const timer = window.setTimeout(() => setWaited(true), CHECK_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
      setWaited(false);
    };
  }, [unknown]);
  if (closed || !copy.payable)
    return <TipsOpenSoon handle={handle} name={recipient} announce={closed} />;
  const trouble = submitting
    ? null
    : tipTrouble({
        answer: notice || (shown.kind === 'failed' ? shown.message : ''),
        recipient,
        rangeText: options.rangeText,
        waited,
      });
  // A tip that may have started stays as it was sent: changed, it would be a second one.
  const locked =
    submitting || trouble?.next === 'wait' || trouble?.next === 'check';
  const typed = selection === 'other';
  const abroad = currency === 'USD';
  const total = amount ? <Money minor={amount} currency={currency} /> : null;
  const longest = Math.max(...presets.map((p) => p.label.length + 1), 5);
  return (
    // No browser form restoration: after Back, the controls must match React's state.
    <form
      ref={form}
      className="pub-card pub-tip"
      onSubmit={submit}
      noValidate
      autoComplete="off"
      {...(submitting ? { 'data-submitting': '' } : {})}
    >
      <h2 className="sr-only">
        Tip {recipient}
        {business ? ` at ${business.name}` : ''}
      </h2>
      <label className="sr-only" htmlFor={`${id}-message`}>
        Your message, if you like
      </label>
      <textarea
        id={`${id}-message`}
        className="pub-say"
        rows={3}
        maxLength={MESSAGE_LIMIT}
        placeholder={`What did ${recipient} do for you?`}
        value={message}
        disabled={locked}
        ref={messageField}
        aria-invalid={messageError ? true : undefined}
        aria-describedby={
          messageError
            ? `${id}-message-error`
            : message
              ? `${id}-count`
              : undefined
        }
        onChange={(event) => typeMessage(event.target.value)}
      />
      {messageError && (
        <p className="tm-field-error" role="alert" id={`${id}-message-error`}>
          {messageError}
        </p>
      )}
      {message && (
        <p className="pub-count" id={`${id}-count`}>
          {message.length} of {MESSAGE_LIMIT}
        </p>
      )}
      {message.trim() && (
        <div className="pub-opt">
          <Tick
            label={`${recipient} may show this on their page`}
            small="With your name, if you give one. Otherwise it stays private."
            checked={noteMayShow}
            disabled={locked}
            onChange={chooseNoteMayShow}
          />
        </div>
      )}
      <div className="pub-line">
        <label htmlFor={`${id}-purpose`}>For</label>
        <select
          id={`${id}-purpose`}
          value={purpose}
          disabled={locked}
          onChange={(event) => choosePurpose(event.currentTarget.value)}
        >
          <option value="">no reason needed</option>
          {purposeOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <div className="pub-line">
        <label htmlFor={`${id}-name`}>From</label>
        <input
          id={`${id}-name`}
          maxLength={NAME_LIMIT}
          autoComplete="name"
          placeholder="your name, if you like"
          value={payerName}
          disabled={locked}
          ref={nameField}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? `${id}-name-error` : undefined}
          onChange={(event) => typeName(event.target.value)}
        />
      </div>
      {nameError && (
        <p className="tm-field-error" role="alert" id={`${id}-name-error`}>
          {nameError}
        </p>
      )}
      {recognition && payerName.trim() && (
        <div className="pub-opt">
          <Tick
            label={`Let ${recipient} recognise me next time`}
            small="They’ll see that you’ve tipped before, and how often. You can stop this from any receipt."
            checked={recognise}
            disabled={locked}
            onChange={chooseRecognise}
          />
        </div>
      )}
      <fieldset
        className="pub-amounts"
        disabled={locked}
        aria-describedby={error && !typed ? `${id}-error` : undefined}
      >
        <legend className="sr-only">Choose an amount</legend>
        <div
          className="pub-amounts__row"
          style={{ '--longest': longest } as CSSProperties}
          {...typedChoiceGroup}
        >
          {presets.map((preset, index) => (
            <label
              key={preset.minor}
              data-suggested={
                (belowMinimum && preset.minor === options.suggestedMinor) ||
                undefined
              }
            >
              <input
                type="radio"
                name={`amount-${id}`}
                value={String(preset.minor)}
                aria-label={abroad ? undefined : `${preset.label} NGN`}
                ref={index === 0 ? firstChoice : undefined}
                checked={selection === String(preset.minor)}
                onChange={() => choosePreset(preset.minor)}
                onClick={() => tapPreset(preset.minor)}
              />
              <span className="money">
                {options.symbol}
                {preset.label}
              </span>
            </label>
          ))}
          <label>
            <input
              type="radio"
              name={`amount-${id}`}
              value="other"
              checked={typed}
              onChange={chooseTyped}
              onClick={tapTyped}
            />
            <span>Other</span>
          </label>
        </div>
        {error && !typed && (
          <p className="tm-field-error" role="alert" id={`${id}-error`}>
            {error}
          </p>
        )}
        <div hidden={!typed} className="pub-own">
          <InputField
            id={`${id}-custom`}
            className="money"
            label={abroad ? 'Your amount, in dollars' : 'Your amount'}
            // In dollars the answer to a wrong amount is this same line, so it is said once.
            hint={abroad && error ? undefined : `${options.rangeText}.`}
            inputMode="decimal"
            autoComplete="off"
            maxLength={16}
            placeholder={options.example}
            value={typed ? custom : ''}
            ref={customField}
            onChange={(event) => typeAmount(event.target.value)}
            error={typed && error ? error : undefined}
          />
        </div>
      </fieldset>
      {settings.dollars && (
        <p className="pub-abroad">
          <button
            type="button"
            className="pub-link"
            disabled={locked}
            onClick={() => chooseCurrency(abroad ? 'NGN' : 'USD')}
          >
            {abroad
              ? 'Pay in naira instead'
              : 'Card from another country? Pay in dollars'}
          </button>
        </p>
      )}
      {celebration && (
        <Tick
          label="Add to the celebration"
          checked={joining}
          disabled={locked}
          onChange={chooseJoining}
        />
      )}
      <Tick
        label="Remember my tips on this phone"
        small="Kept in this browser only. No amounts or messages."
        checked={remember}
        disabled={locked}
        onChange={setRemember}
      />
      {/* On a phone this whole block is fixed to the foot of the screen (pub-tip.css). The class
          `composer-action` is how the form finds its Tip bar. */}
      <div className="pub-bar composer-action">
        {trouble && (
          <PubNote tone={trouble.tone} title={trouble.title}>
            {trouble.words}
          </PubNote>
        )}
        {/* Business release 2 (Q9): the agreed share is told before paying, in words. */}
        {disclosed && (
          <p className="pub-bar__share" data-testid="tip-share">
            Of what {recipient} receives, they keep{' '}
            {disclosed.personKeepsPercent}% and {disclosed.businessPercent}%
            goes to {disclosed.businessName}.
          </p>
        )}
        {trouble?.next === 'refresh' ? (
          <PubButton kind="go" onClick={() => location.reload()}>
            Refresh the page
          </PubButton>
        ) : (
          <PubButton
            kind="go"
            type={trouble?.next === 'naira' ? 'button' : 'submit'}
            busy={submitting}
            {...(trouble?.next === 'naira' && {
              onClick: (event: MouseEvent) => {
                // This press turns it into the naira tip's button; it must not also send that tip.
                event.preventDefault();
                chooseCurrency('NGN');
              },
            })}
            // Asked again before TipMe has checked, the answer would be the same.
            disabled={trouble?.next === 'wait'}
          >
            {submitting ? (
              'Starting your tip'
            ) : trouble?.next === 'check' ? (
              'Check again'
            ) : trouble?.next === 'naira' ? (
              'Tip in naira'
            ) : trouble?.next === 'again' && total ? (
              <span>Try again · {total}</span>
            ) : total ? (
              <span>Tip {total}</span>
            ) : (
              'Tip'
            )}
          </PubButton>
        )}
        {refundFeeBps ? (
          <p>
            <b>
              If it’s refunded, TipMe keeps its {bpsToPercent(refundFeeBps)}{' '}
              fee.
            </b>
          </p>
        ) : null}
        {copy.formDisclaimer && <p>{copy.formDisclaimer}</p>}
        {pilotNotice}
      </div>
    </form>
  );
}
