'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FormEvent,
} from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import {
  GIFT_FIELD_LIMITS,
  purposeAsked,
  type PublicGivingPage,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { InputField } from '@tipme/ui';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { CategoryIcon } from '@/components/giving/category-grid';
import { Money } from '@/components/money';
import { formatNaira } from '@/lib/demo-amount';
import { giftStartBody } from '@/lib/giving/give-api';
import {
  emptyDraft,
  GIVING_FOCUS_KEY,
  type GiveDraft,
} from '@/lib/giving/give-flow';
import {
  giftKey,
  giveCheck,
  giveTrouble,
  giveWho,
  type GiftKey,
  type GiveProblems,
  type GiveTrouble,
} from '@/lib/giving/give-one';
import { emailUse } from '@/lib/giving/gift-pay';
import { startGiftAndLeave } from '@/lib/giving/start-gift';
import { newUuid } from '@/lib/random-id';
import { PubButton, PubNote } from './pub-parts';
import { useEndTyping } from '../use-end-typing';
import { Tick } from './tip-form';
import { useBarRoom } from './use-bar-room';

// The redesigned giving page's form (batch 11, approved on the review board, 27 Dec 2026), behind the
// public_redesign switch: what it's for, how much, and the rest if they like, on one card. Which
// branch stays a step of its own, as each branch has its own address and purposes. The rules are the
// steps' (give-one.ts); the server checks every amount and field again when the gift starts.

const COPY = GIVING_COPY.page;
/** So many purposes show at once; one more alone is shown rather than hidden. */
const FIRST = 6;
/** A name longer than this takes the card's whole width. */
const LONG_PURPOSE = 26;
const noSubscription = () => () => undefined;

/** What was filled in, kept while someone looks at the branches again. */
interface Kept {
  draft: GiveDraft;
  selection: string;
  custom: string;
  closed: string[];
  key: GiftKey | null;
}

/** Which branch: each is a link to its own page, so the browser's Back returns here. */
function Branches({
  page,
  qr,
  focused,
  onNotSure,
}: {
  page: PublicGivingPage;
  qr: boolean;
  /** Came back from the form: the question takes the focus. */
  focused: boolean;
  onNotSure: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focused) heading.current?.focus();
  }, [focused]);
  const { slug, name } = page.organisation;
  return (
    <section className="pub-card">
      <h2 ref={heading} tabIndex={-1}>
        {COPY.branchQuestion}
      </h2>
      <nav aria-label={COPY.branchesLabel}>
        <ul className="pub-branches" role="list">
          {(page.branches ?? []).map((branch) => (
            <li key={branch.slug}>
              <Link
                href={`/give/${slug}/${branch.slug}${qr ? '?src=qr' : ''}`}
                // The branch's page moves the focus to its form, as today's does.
                onClick={() => {
                  try {
                    sessionStorage.setItem(GIVING_FOCUS_KEY, '1');
                  } catch {
                    // No storage: focus starts at the top of the page, as on any arrival.
                  }
                }}
              >
                <span>
                  {branch.name}
                  <small>{branch.city}</small>
                </span>
                <NavIcon name="chev" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="pub-acts">
        <PubButton onClick={onNotSure}>{GIVING_COPY.notSure(name)}</PubButton>
      </div>
    </section>
  );
}

export function GiveForm({
  page,
  source,
}: {
  page: PublicGivingPage;
  source: GiveDraft['source'];
}) {
  // A purpose's own link goes straight to the form, as today's does.
  const [picking, setPicking] = useState(
    page.branches !== null && !page.category,
  );
  const [returned, setReturned] = useState(false);
  const [kept, setKept] = useState<Kept | null>(null);
  if (picking && page.branches)
    return (
      <Branches
        page={page}
        qr={source === 'qr'}
        focused={returned}
        onNotSure={() => {
          setReturned(true);
          setPicking(false);
        }}
      />
    );
  return (
    <TheForm
      page={page}
      source={source}
      focused={returned}
      kept={kept}
      onBranches={
        page.branches
          ? (filled) => {
              setKept(filled);
              setReturned(true);
              setPicking(true);
            }
          : null
      }
    />
  );
}

function TheForm({
  page,
  source,
  focused,
  kept,
  onBranches,
}: {
  page: PublicGivingPage;
  source: GiveDraft['source'];
  /** Arrived from the branches on this page: the form takes the focus. */
  focused: boolean;
  kept: Kept | null;
  onBranches: ((filled: Kept) => void) | null;
}) {
  const id = useId();
  const { name } = page.organisation;
  const [closed, setClosed] = useState<string[]>(kept?.closed ?? []);
  const open = page.categories.filter((one) => !closed.includes(one.slug));
  // The only purpose there is needs no question.
  const only = page.categories.length === 1 ? page.categories[0] : undefined;
  const [draft, setDraft] = useState<GiveDraft>(() => {
    if (kept) return kept.draft;
    const empty = emptyDraft(page, source);
    return { ...empty, categorySlug: empty.categorySlug ?? only?.slug ?? null };
  });
  // A quick amount's kobo, 'other' for the typed one, '' for none yet.
  const [selection, setSelection] = useState(kept?.selection ?? '');
  const [custom, setCustom] = useState(kept?.custom ?? '');
  // The link named what it's for: said rather than asked, until they want another.
  const [asking, setAsking] = useState(!page.category && !only);
  const [all, setAll] = useState(false);
  const [gone, setGone] = useState<string | null>(null);
  const [problems, setProblems] = useState<GiveProblems>({});
  const [trouble, setTrouble] = useState<GiveTrouble | null>(null);
  const [giving, setGiving] = useState(false);
  const key = useRef<GiftKey | null>(kept?.key ?? null);
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const customField = useRef<HTMLInputElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const byPointer = useRef(false);
  useBarRoom(bar);
  useEndTyping();
  // Until this script runs, Give and Enter do nothing: the browser's own sending would open the page
  // afresh, without what was typed or that a printed code opened it.
  const ready = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );

  const first = (group: 'purpose' | 'amount') =>
    (
      form.current?.querySelector<HTMLElement>(
        `input[data-group='${group}']:checked`,
      ) ??
      form.current?.querySelector<HTMLElement>(`input[data-group='${group}']`)
    )?.focus();

  // From the branches (on this page, or the page before): the focus comes along.
  useEffect(() => {
    let arrived = focused;
    try {
      arrived ||= sessionStorage.getItem(GIVING_FOCUS_KEY) === '1';
      sessionStorage.removeItem(GIVING_FOCUS_KEY);
    } catch {
      // No storage: as on any arrival.
    }
    if (arrived) heading.current?.focus();
  }, [focused]);
  // Chosen or typed before this script ran (a slow phone): the page shows it, so the gift must hold it.
  useEffect(() => {
    const shown = form.current;
    if (!shown) return;
    const value = (field: string) =>
      shown.querySelector<HTMLInputElement>(`[data-field='${field}']`)?.value ??
      '';
    const picked = (group: string) =>
      shown.querySelector<HTMLInputElement>(
        `input[data-group='${group}']:checked`,
      )?.value;
    const purpose = picked('purpose');
    const amount = picked('amount');
    if (amount) setSelection(amount);
    if (value('custom')) setCustom(value('custom'));
    setDraft((now) => ({
      ...now,
      categorySlug: purpose ?? now.categorySlug,
      name: value('name') || now.name,
      email: value('email') || now.email,
      note: value('note') || now.note,
      purposeNote: value('what') || now.purposeNote,
    }));
  }, []);
  // Back from our payment partner's page the browser may bring this one back still busy. Ready again;
  // the gift's key is kept, so Give again is the same gift, never a second one.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setGiving(false);
    };
    addEventListener('pageshow', restored);
    return () => removeEventListener('pageshow', restored);
  }, []);

  const stopped = trouble?.next === 'stop';
  const edit = (patch: Partial<GiveDraft>, clears?: keyof GiveProblems) => {
    setDraft((now) => ({ ...now, ...patch }));
    if (clears) setProblems((now) => ({ ...now, [clears]: undefined }));
    if (!stopped) setTrouble(null);
  };
  const chooseAmount = (value: string) => {
    setSelection(value);
    setProblems((now) => ({ ...now, amount: undefined }));
    if (!stopped) setTrouble(null);
  };

  if (open.length === 0)
    return (
      <section className="pub-card">
        <h2 ref={heading} tabIndex={-1}>
          {gone ? `${gone} has closed` : 'Nothing to give towards yet'}
        </h2>
        <p className="pub-lede">
          {gone
            ? `No money was taken. ${name} has nothing else to give towards right now.`
            : `${name} hasn’t added anything. Please check back later.`}
        </p>
      </section>
    );

  const { amountMinor } = giveCheck({ ...draft, selection, custom }, page);
  const category = open.find((one) => one.slug === draft.categorySlug) ?? null;
  const who = category && giveWho(page, category);
  const typed = selection === 'other';
  const min = formatNaira(page.minMinor);
  const range = page.maxMinor
    ? COPY.rangeBetween(min, formatNaira(page.maxMinor))
    : COPY.rangeFrom(min);
  const longest = Math.max(
    ...page.quickPicksMinor.map((minor) => formatNaira(minor).length),
    5,
  );
  const few =
    all ||
    open.length <= FIRST + 1 ||
    open.findIndex((one) => one.slug === draft.categorySlug) >= FIRST;
  const listed = few ? open : open.slice(0, FIRST);

  const give = async (event: FormEvent) => {
    event.preventDefault();
    if (giving || stopped) return;
    // A phone's Go key, with Give stepped aside for the keyboard: bring it back first, rather than
    // start anything they can't see.
    const field = document.activeElement;
    if (
      bar.current &&
      getComputedStyle(bar.current).position === 'fixed' &&
      field instanceof HTMLElement &&
      field.matches("input:not([type='radio'], [type='checkbox']), textarea")
    ) {
      field.blur();
      return;
    }
    const checked = giveCheck({ ...draft, selection, custom }, page);
    const { problems: found } = checked;
    setTrouble(null);
    setProblems(found);
    if (found.purpose) first('purpose');
    else if (found.amount) {
      if (typed) customField.current?.focus();
      else first('amount');
    } else if (found.email) emailField.current?.focus();
    if (checked.amountMinor === null || Object.keys(found).length > 0) return;
    const gift = { ...draft, amountMinor: checked.amountMinor };
    key.current = giftKey(key.current, giftStartBody(gift, page, ''), newUuid);
    setGiving(true);
    let code: string | null;
    try {
      code = await startGiftAndLeave(
        giftStartBody(gift, page, key.current.key),
      );
    } catch {
      code = 'UNKNOWN';
    }
    // Leaving for our payment partner's page: it stays busy until then.
    if (code === null) return;
    // It closed while the page was open: said where another is chosen, without it.
    if (code === 'GIVING_CATEGORY_NOT_FOUND' && category) {
      flushSync(() => {
        setGiving(false);
        setClosed((now) => [...now, category.slug]);
        setGone(category.name);
        setDraft((now) => ({ ...now, categorySlug: null }));
        setAsking(true);
      });
      if (form.current) first('purpose');
      else heading.current?.focus();
      return;
    }
    flushSync(() => {
      setGiving(false);
      setTrouble(giveTrouble(code, page));
    });
    // A busy button can't hold the focus: back to it, for whoever pressed it from the keyboard.
    if (document.activeElement === document.body)
      bar.current?.querySelector('button')?.focus({ preventScroll: true });
  };

  return (
    // No browser form restoration: after Back, the controls must match React's state.
    <form
      ref={form}
      className="pub-card pub-tip pub-give"
      onSubmit={(event) => void give(event)}
      noValidate
      autoComplete="off"
    >
      <h2 ref={heading} tabIndex={-1} className="sr-only">
        Give to {name}
      </h2>
      {asking ? (
        <fieldset
          className="pub-ask"
          disabled={giving}
          aria-describedby={
            problems.purpose
              ? `${id}-purpose-e`
              : gone
                ? `${id}-gone`
                : undefined
          }
        >
          <legend>{GIVING_COPY.whatToGive}</legend>
          {gone && (
            <div id={`${id}-gone`}>
              <PubNote tone="warn" title={`${gone} has closed`}>
                No money was taken. Choose another.
              </PubNote>
            </div>
          )}
          <div
            className="pub-purposes"
            {...(listed.some((one) => one.name.length > LONG_PURPOSE)
              ? { 'data-long': '' }
              : {})}
          >
            {listed.map((one) => (
              <label key={one.slug}>
                <input
                  type="radio"
                  name={`${id}-purpose`}
                  value={one.slug}
                  data-group="purpose"
                  checked={draft.categorySlug === one.slug}
                  onChange={() => {
                    setGone(null);
                    edit({ categorySlug: one.slug }, 'purpose');
                  }}
                />
                <CategoryIcon icon={one.icon} />
                <span>{one.name}</span>
              </label>
            ))}
          </div>
          {listed.length < open.length && (
            <button
              type="button"
              className="pub-link"
              onClick={() => {
                flushSync(() => setAll(true));
                form.current
                  ?.querySelectorAll<HTMLElement>("[data-group='purpose']")
                  [FIRST]?.focus();
              }}
            >
              Show {open.length - listed.length} more
            </button>
          )}
          {problems.purpose && (
            <p className="tm-field-error" role="alert" id={`${id}-purpose-e`}>
              {problems.purpose}
            </p>
          )}
        </fieldset>
      ) : (
        category &&
        (page.category || category.slug !== 'other') && (
          <div className="pub-for">
            <CategoryIcon icon={category.icon} />
            <p>
              <small>You’re giving towards</small>
              <b>{category.name}</b>
            </p>
            {open.length > 1 && (
              <button
                type="button"
                className="pub-link"
                disabled={giving}
                onClick={() => {
                  flushSync(() => setAsking(true));
                  first('purpose');
                }}
              >
                {COPY.change}
              </button>
            )}
          </div>
        )
      )}
      <fieldset
        className="pub-ask"
        disabled={giving}
        aria-describedby={
          problems.amount && !typed ? `${id}-amount-e` : undefined
        }
      >
        <legend>{COPY.amountQuestion}</legend>
        <div
          className="pub-amounts__row"
          style={{ '--longest': longest } as CSSProperties}
          // A tap on Other goes on to its field; arrowing through the choices stays in the group
          // (WCAG 3.2.2), as the tip form has it.
          onPointerDown={() => {
            byPointer.current = true;
          }}
          onKeyDown={() => {
            byPointer.current = false;
          }}
        >
          {page.quickPicksMinor.map((minor) => (
            <label key={minor}>
              <input
                type="radio"
                name={`${id}-amount`}
                value={minor}
                data-group="amount"
                checked={selection === minor}
                onChange={() => chooseAmount(minor)}
              />
              <Money minor={minor} />
            </label>
          ))}
          <label>
            <input
              type="radio"
              name={`${id}-amount`}
              value="other"
              data-group="amount"
              checked={typed}
              onChange={() => {
                flushSync(() => chooseAmount('other'));
                if (byPointer.current) customField.current?.focus();
              }}
            />
            <span>Other</span>
          </label>
        </div>
        {problems.amount && !typed && (
          <p className="tm-field-error" role="alert" id={`${id}-amount-e`}>
            {problems.amount}
          </p>
        )}
        <div hidden={!typed} className="pub-own">
          <InputField
            id={`${id}-custom`}
            className="money"
            label="Your amount"
            hint={`${range}.`}
            inputMode="decimal"
            autoComplete="off"
            maxLength={16}
            data-field="custom"
            value={custom}
            ref={customField}
            onChange={(event) => {
              setCustom(event.target.value);
              chooseAmount('other');
            }}
            error={typed && problems.amount ? problems.amount : undefined}
          />
        </div>
      </fieldset>
      <div className="pub-lines">
        {purposeAsked({
          asksPurpose: page.asksPurpose,
          categorySlug: draft.categorySlug,
        }) && (
          <div className="pub-line">
            <label htmlFor={`${id}-what`}>What for</label>
            <input
              id={`${id}-what`}
              data-field="what"
              maxLength={GIFT_FIELD_LIMITS.purposeNote}
              autoComplete="off"
              placeholder="if you have something in mind"
              value={draft.purposeNote}
              disabled={giving}
              onChange={(event) => edit({ purposeNote: event.target.value })}
            />
          </div>
        )}
        <div className="pub-line pub-line--tall">
          <label htmlFor={`${id}-note`}>Note</label>
          <textarea
            id={`${id}-note`}
            data-field="note"
            rows={1}
            maxLength={GIFT_FIELD_LIMITS.note}
            placeholder="a few words, if you like"
            value={draft.note}
            disabled={giving}
            onChange={(event) => edit({ note: event.target.value })}
          />
        </div>
        {page.askName && (
          <div className="pub-line">
            <label htmlFor={`${id}-name`}>From</label>
            <input
              id={`${id}-name`}
              data-field="name"
              maxLength={GIFT_FIELD_LIMITS.name}
              autoComplete="name"
              placeholder="your name, if you like"
              value={draft.name}
              disabled={giving}
              onChange={(event) => edit({ name: event.target.value })}
            />
          </div>
        )}
        <div className="pub-line">
          <label htmlFor={`${id}-email`}>Receipt to</label>
          <input
            id={`${id}-email`}
            data-field="email"
            type="email"
            inputMode="email"
            maxLength={GIFT_FIELD_LIMITS.email}
            autoComplete="email"
            placeholder="your email, if you like"
            value={draft.email}
            disabled={giving}
            ref={emailField}
            aria-invalid={problems.email ? true : undefined}
            aria-describedby={problems.email ? `${id}-email-e` : undefined}
            onChange={(event) => edit({ email: event.target.value }, 'email')}
          />
        </div>
        {problems.email && (
          <p className="tm-field-error" role="alert" id={`${id}-email-e`}>
            {problems.email}
          </p>
        )}
        {(draft.email.trim() || draft.shareContact) && (
          <div className="pub-opt">
            <Tick
              label={`${name} can see my email`}
              small={
                page.organisation.ownPage
                  ? emailUse(true)
                  : 'Otherwise we use it only to send your receipt.'
              }
              checked={draft.shareContact}
              disabled={giving}
              onChange={(on) => edit({ shareContact: on }, 'email')}
            />
          </div>
        )}
        <p className="pub-lines__sees">
          {name} sees your {page.askName ? 'note and name' : 'note'}.
        </p>
        {onBranches && (
          <button
            type="button"
            className="pub-link"
            disabled={giving}
            onClick={() =>
              onBranches({ draft, selection, custom, closed, key: key.current })
            }
          >
            Choose a branch
          </button>
        )}
      </div>
      {/* On a phone this whole block is fixed to the foot of the screen (pub-tip.css). */}
      <div className="pub-bar" ref={bar}>
        {trouble && (
          <div id={`${id}-trouble`}>
            <PubNote tone={trouble.tone} title={trouble.title}>
              {trouble.words}
            </PubNote>
          </div>
        )}
        {who && amountMinor !== null && !stopped && (
          <p className="pub-bar__who">
            <span>
              To {who.to}
              {who.towards && ','}
            </span>
            {who.towards && <span>for {who.towards}</span>}
          </p>
        )}
        {stopped ? (
          // Nothing more can be done on this page: a fresh one says how it stands now.
          <PubButton
            key="fresh"
            kind="go"
            aria-describedby={`${id}-trouble`}
            onClick={() => location.reload()}
          >
            Refresh the page
          </PubButton>
        ) : (
          <PubButton
            key="give"
            kind="go"
            type={ready ? 'submit' : 'button'}
            busy={giving}
            aria-describedby={trouble ? `${id}-trouble` : undefined}
          >
            {giving ? (
              page.organisation.ownPage ? (
                'Starting your gift'
              ) : (
                'Opening our payment partner'
              )
            ) : amountMinor !== null ? (
              <span>
                {trouble?.next === 'again' ? 'Try again · ' : 'Give '}
                <Money minor={amountMinor} />
              </span>
            ) : (
              'Give'
            )}
          </PubButton>
        )}
        <p>No account needed. You pay exactly this amount.</p>
      </div>
    </form>
  );
}
