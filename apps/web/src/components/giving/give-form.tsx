'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import {
  GIFT_FIELD_LIMITS,
  purposeAsked,
  type PublicGivingPage,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { AmountChoice, Button, InputField, TextareaField } from '@tipme/ui';
import { formatNaira } from '@/lib/demo-amount';
import {
  amountProblem,
  categoryOf,
  emptyDraft,
  firstStep,
  GIVER_FEE_MINOR,
  GIVING_FOCUS_KEY,
  type GiveDraft,
  type GiveStep,
} from '@/lib/giving/give-flow';
import { startGift } from '@/lib/api-client';
import {
  feeAfterTotalChanged,
  giftStartBody,
  giveDeviceKey,
  giveRefusal,
  refusalStep,
} from '@/lib/giving/give-api';
import { giftTokenKey } from '@/lib/giving/pending-gift';
import { newUuid } from '@/lib/random-id';
import { amountOptions, keyLayout } from '@/lib/tip-amounts';
import { BranchPicker } from './branch-picker';
import { CategoryGrid, CategoryIcon } from './category-grid';
import { GiveSummary } from './give-summary';

// TipMe Giving, Task 9 (spec §6.1): the giver's steps, one at a time, on one page. The only client
// island on a giving page. The summary starts the gift (Task 18) and opens our payment partner's
// page; the server checks every amount and field again then, by the same rules (give-api.ts).

const COPY = GIVING_COPY.page;
// The gift contract's lengths, which the database's checks hold too.
const NAME_LIMIT = GIFT_FIELD_LIMITS.name;
const NOTE_LIMIT = GIFT_FIELD_LIMITS.note;
const PURPOSE_LIMIT = GIFT_FIELD_LIMITS.purposeNote;
const EMAIL_LIMIT = GIFT_FIELD_LIMITS.email;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Where Back goes from each step; null where there is nothing before it on this page. */
function previous(step: GiveStep, page: PublicGivingPage): GiveStep | null {
  switch (step) {
    case 'summary':
      return 'details';
    case 'details':
      return 'amount';
    case 'amount':
      return 'category';
    case 'category':
      return page.branches ? 'branch' : null;
    case 'branch':
      return null;
  }
}

export function GiveForm({
  page,
  source,
  giveEnabled,
}: {
  page: PublicGivingPage;
  source: GiveDraft['source'];
  giveEnabled: boolean;
}) {
  const id = useId();
  const [step, setStep] = useState<GiveStep>(() => firstStep(page));
  const [draft, setDraft] = useState<GiveDraft>(() => emptyDraft(page, source));
  // The amount keys: a quick pick's kobo, 'other' for the typed amount, '' for none yet.
  const [selection, setSelection] = useState('');
  const [custom, setCustom] = useState('');
  const [amountError, setAmountError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [giveError, setGiveError] = useState('');
  // Categories the server said closed while this page was open: left out, with why (review B m2).
  const [closed, setClosed] = useState<string[]>([]);
  const [categoryNotice, setCategoryNotice] = useState('');
  // The giver's fee the summary shows and the start sends: GIVER_FEE_MINOR until the server says the
  // total changed (GIVING_TOTAL_CHANGED carries the one it charges now, Task 19).
  const [giverFee, setGiverFee] = useState(GIVER_FEE_MINOR);
  // One gift per visit to the summary: a retry there is the same gift (the API's idempotency key).
  const giftKey = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const moved = useRef(false);

  // A new step takes focus at its question, so a screen reader hears where it is (not on arrival).
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);
  // Arrived from the branch picker: its choice was a step too, so focus moves here as well.
  useEffect(() => {
    try {
      if (sessionStorage.getItem(GIVING_FOCUS_KEY) !== '1') return;
      sessionStorage.removeItem(GIVING_FOCUS_KEY);
    } catch {
      return;
    }
    heading.current?.focus();
  }, []);

  const go = (next: GiveStep) => {
    moved.current = true;
    setStep(next);
  };
  const edit = (patch: Partial<GiveDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));

  const name = page.organisation.name;
  const options = amountOptions({
    presetsMinor: page.quickPicksMinor,
    minMinor: page.minMinor,
  });
  const presets = options.presets.map((preset) => ({
    ...preset,
    label: `₦${preset.label}`,
  }));
  const layout = keyLayout(presets.map((preset) => preset.label));
  const min = formatNaira(page.minMinor);
  const max = page.maxMinor === null ? null : formatNaira(page.maxMinor);
  const category = categoryOf(draft, page);
  const open = page.categories.filter((entry) => !closed.includes(entry.slug));
  const back = previous(step, page);

  const chooseAmount = (event: FormEvent) => {
    event.preventDefault();
    let minor: bigint | null = null;
    if (selection === 'other') {
      const typed = options.parse(custom.trim());
      if (typed === null) {
        setAmountError(
          options.belowMinimum(custom.trim())
            ? COPY.belowMinimum(min)
            : custom.trim()
              ? COPY.amountUnreadable
              : COPY.amountMissing,
        );
        return;
      }
      minor = BigInt(typed);
    } else if (selection) minor = BigInt(selection);
    if (minor === null) {
      setAmountError(COPY.amountMissing);
      return;
    }
    const problem = amountProblem(minor, page);
    if (problem) {
      setAmountError(
        problem === 'below_min'
          ? COPY.belowMinimum(min)
          : COPY.aboveMaximum(max ?? ''),
      );
      return;
    }
    edit({ amountMinor: minor });
    go('details');
  };

  const confirmDetails = (event: FormEvent) => {
    event.preventDefault();
    const email = draft.email.trim();
    if (email && !EMAIL.test(email)) {
      setEmailError(COPY.emailInvalid);
      emailField.current?.focus();
      return;
    }
    // Sharing is the email: a tick with none is refused, never silently dropped.
    if (draft.shareContact && !email) {
      setEmailError(COPY.shareNeedsEmail);
      emailField.current?.focus();
      return;
    }
    edit({ email });
    giftKey.current = null;
    setGiveError('');
    setGiverFee(GIVER_FEE_MINOR);
    go('summary');
  };

  /** Starts the gift and leaves for our payment partner's page; false when it didn't start. */
  const give = async (current: GiveDraft): Promise<boolean> => {
    setGiveError('');
    giftKey.current ??= newUuid();
    let storage: Storage | undefined;
    try {
      storage = sessionStorage;
    } catch {
      storage = undefined;
    }
    const result = await startGift(
      giftStartBody(current, page, giftKey.current, giverFee),
      giveDeviceKey(storage),
    );
    if (!result.ok) {
      const refusal = giveRefusal(result.code, name, page);
      // The category closed: back to the categories without it, to choose another.
      if (refusalStep(result.code) === 'category') {
        const gone = current.categorySlug;
        if (gone !== null) setClosed((now) => [...now, gone]);
        edit({ categorySlug: null });
        setCategoryNotice(refusal);
        go('category');
        return false;
      }
      setGiveError(refusal);
      // The summary shows the total the server charges now; the next Give sends that one.
      if (
        result.code === 'GIVING_TOTAL_CHANGED' &&
        current.amountMinor !== null
      ) {
        const fee = feeAfterTotalChanged(
          current.amountMinor,
          result.giverTotalMinor,
        );
        if (fee !== null) setGiverFee(fee);
      }
      return false;
    }
    // The receipt's token stays in this tab, never in an address a server logs (as for tips).
    try {
      storage?.setItem(
        giftTokenKey(result.data.giftId),
        result.data.receiptToken,
      );
    } catch {
      // Without session storage the receipt asks for its link; the email carries it too.
    }
    location.assign(result.data.checkoutUrl);
    return true;
  };

  const question =
    step === 'branch'
      ? COPY.branchQuestion
      : step === 'category'
        ? GIVING_COPY.whatToGive
        : step === 'amount'
          ? COPY.amountQuestion
          : step === 'details'
            ? COPY.detailsQuestion
            : COPY.summaryQuestion;

  const aboveMax = (value: string) => {
    const typed = options.parse(value.trim());
    return typed !== null && amountProblem(BigInt(typed), page) === 'above_max';
  };

  return (
    <section
      className="give-panel"
      aria-labelledby={`${id}-question`}
      data-step={step}
    >
      <div className="give-panel__top">
        {back && (
          <button
            type="button"
            className="give-back"
            onClick={() => {
              setAmountError('');
              setEmailError('');
              go(back);
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M15 6l-6 6 6 6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            {COPY.back}
          </button>
        )}
      </div>
      <h2
        id={`${id}-question`}
        ref={heading}
        tabIndex={-1}
        className="give-panel__title"
      >
        {question}
      </h2>

      {step === 'branch' && page.branches && (
        <BranchPicker
          organisation={page.organisation}
          branches={page.branches}
          qr={source === 'qr'}
          onNotSure={() => {
            edit({ branchSlug: null });
            go('category');
          }}
        />
      )}

      {step === 'category' && categoryNotice && (
        <p className="tm-field-error" role="alert">
          {categoryNotice}
        </p>
      )}
      {step === 'category' &&
        (open.length === 0 ? (
          <p className="give-panel__lead">{COPY.noCategories(name)}</p>
        ) : (
          <CategoryGrid
            categories={open}
            label={COPY.categoriesLabel}
            chosen={draft.categorySlug}
            onChoose={(slug) => {
              setCategoryNotice('');
              edit({ categorySlug: slug });
              go('amount');
            }}
          />
        ))}

      {step === 'amount' && (
        <form className="give-step" onSubmit={chooseAmount} noValidate>
          {category && (
            <p className="give-chosen">
              <span className="give-chosen__icon">
                <CategoryIcon icon={category.icon} />
              </span>
              <span>{category.name}</span>
            </p>
          )}
          <fieldset
            className="give-amounts"
            aria-describedby={`${id}-currency${amountError && selection !== 'other' ? ` ${id}-amount-error` : ''}`}
          >
            <legend className="sr-only">{COPY.amountQuestion}</legend>
            <p id={`${id}-currency`} className="sr-only">
              {COPY.amountsInNaira}
            </p>
            <div className="amount-fit">
              <div
                className="amount-options"
                style={
                  {
                    '--keys-small': layout.small,
                    '--keys-medium': layout.medium,
                    '--keys-large': layout.large,
                  } as CSSProperties
                }
              >
                {presets.map((preset) => (
                  <AmountChoice
                    key={preset.minor}
                    className="money"
                    name={`${id}-amount`}
                    value={String(preset.minor)}
                    checked={selection === String(preset.minor)}
                    onChange={() => {
                      setSelection(String(preset.minor));
                      setCustom('');
                      setAmountError('');
                    }}
                  >
                    {preset.label}
                  </AmountChoice>
                ))}
              </div>
            </div>
            {amountError && selection !== 'other' && (
              <p
                className="tm-field-error"
                role="alert"
                id={`${id}-amount-error`}
              >
                {amountError}
              </p>
            )}
          </fieldset>
          <InputField
            id={`${id}-custom`}
            className="money"
            label={COPY.otherAmount(
              max ? COPY.rangeBetween(min, max) : COPY.rangeFrom(min),
            )}
            inputMode="decimal"
            autoComplete="off"
            maxLength={16}
            value={custom}
            onChange={(event) => {
              setSelection(event.target.value ? 'other' : '');
              setCustom(event.target.value);
              setAmountError('');
            }}
            error={
              selection === 'other' && amountError ? amountError : undefined
            }
            flag={
              options.belowMinimum(custom.trim())
                ? COPY.belowFlag(min)
                : max && aboveMax(custom)
                  ? COPY.aboveFlag(max)
                  : ''
            }
          />
          <Button type="submit" variant="continue" className="give-continue">
            {COPY.continue}
          </Button>
        </form>
      )}

      {step === 'details' && (
        <form className="give-step" onSubmit={confirmDetails} noValidate>
          <p className="give-panel__lead">{COPY.detailsLead}</p>
          {page.askName && (
            <InputField
              id={`${id}-name`}
              label={COPY.nameLabel}
              hint={COPY.nameHint(name)}
              maxLength={NAME_LIMIT}
              autoComplete="name"
              value={draft.name}
              onChange={(event) => edit({ name: event.target.value })}
            />
          )}
          <InputField
            id={`${id}-email`}
            type="email"
            label={COPY.emailLabel}
            hint={COPY.emailHint}
            maxLength={EMAIL_LIMIT}
            autoComplete="email"
            inputMode="email"
            value={draft.email}
            ref={emailField}
            onChange={(event) => {
              edit({ email: event.target.value });
              setEmailError('');
            }}
            error={emailError || undefined}
          />
          <div className="tip-remember give-share">
            <input
              id={`${id}-share`}
              type="checkbox"
              checked={draft.shareContact}
              aria-describedby={`${id}-share-hint`}
              onChange={(event) => {
                edit({ shareContact: event.target.checked });
                if (emailError === COPY.shareNeedsEmail) setEmailError('');
              }}
            />
            <span>
              <label htmlFor={`${id}-share`}>
                {GIVING_COPY.shareContact(name)}
              </label>
              <small id={`${id}-share-hint`}>{COPY.shareHint(name)}</small>
            </span>
          </div>
          {purposeAsked({
            asksPurpose: page.asksPurpose,
            categorySlug: draft.categorySlug,
          }) && (
            <InputField
              id={`${id}-purpose`}
              label={COPY.purposeLabel}
              maxLength={PURPOSE_LIMIT}
              autoComplete="off"
              value={draft.purposeNote}
              onChange={(event) => edit({ purposeNote: event.target.value })}
            />
          )}
          <TextareaField
            id={`${id}-note`}
            label={COPY.noteLabel(name)}
            maxLength={NOTE_LIMIT}
            rows={2}
            value={draft.note}
            onChange={(event) => edit({ note: event.target.value })}
          />
          <Button type="submit" variant="continue" className="give-continue">
            {COPY.continue}
          </Button>
        </form>
      )}

      {step === 'summary' && (
        <GiveSummary
          page={page}
          draft={draft}
          giverFeeMinor={giverFee}
          giveEnabled={giveEnabled}
          onGive={give}
          error={giveError}
        />
      )}
    </section>
  );
}
