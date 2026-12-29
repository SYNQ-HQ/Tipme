'use client';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import type {
  AmountChoice as AmountChoiceMade,
  PublicDollarTips,
  StudioStyleId,
  TipAmounts,
  TipPurpose,
  TipQuote,
} from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { parseTipLink } from '@tipme/contracts/tip-link';
import type { TipWords } from '@tipme/contracts/tip-pill';
import { track, visitChannel } from '@/lib/analytics';
import { keepClearOfBar } from '@/lib/clear-of-bar';
import { newUuid } from '@/lib/random-id';
import {
  createTip,
  quoteDollarTip,
  quoteTip,
  type ApiFailure,
} from '@/lib/api-client';
import { quotedInDollars, type TipCurrency } from '@/lib/dollars';
import { amountOptions, dollarOptions, keyLayout } from '@/lib/tip-amounts';
import {
  AMOUNT_MISMATCH,
  CHECK_UNREACHED,
  DOLLARS_CLOSED,
  QUOTE_STALE,
  START_ENDED,
  START_UNKNOWN,
  amountsChanged,
} from '@/lib/tip-form-words';
import { purposeOptions } from '@/lib/tip-purpose';
import { pendingTipKey, statusTokenKey } from '@/lib/pending-tip';
import { handOverEmail, readOwnEmail } from '@/lib/pay/own-email';
import { withToken } from '@/lib/receipt-token';
import { supporterKeyFor } from '@/lib/supporter-keys';
import { onReconnect, sendWithOneRetry } from '@/lib/connection';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import type { PaymentMode } from '@/lib/payment-mode';
import { campaignFromPath } from '@/lib/campaign-link';
import { aroundAmount, skinTipLabel } from './tip-skin-label';
import { useEndTyping } from './use-end-typing';

export type QuoteState =
  | { kind: 'idle' }
  | { kind: 'loading'; amount: number }
  | { kind: 'ready'; quote: TipQuote }
  | { kind: 'failed'; amount: number; message: string };

const newIdempotencyKey = newUuid;
// The sticky panel's top offset and a little room under it (globals.css).
const PANEL_MARGIN_PX = 32;
// packages/contracts/src/checkout.ts: what a tip may carry.
export const MESSAGE_LIMIT = 280;
export const NAME_LIMIT = 60;

export const failureMessage = (
  failure: ApiFailure,
  rangeText: string,
  recipient: string,
): string => {
  if (failure.code === 'NETWORK') return CONNECTION_COPY.tipDropped;
  // You collect (spec §2.2): refused before paying, so nothing was charged. No reason, amount or
  // cap is given, to protect the recipient's privacy.
  if (failure.code === 'PAGE_PAUSED')
    return COLLECT_COPY.pausedSupporter(recipient);
  // Business Free's limits: their tips at this place are paused. Why is the business's own matter.
  if (failure.code === 'TIPS_PAUSED_HERE')
    return 'This person isn’t taking tips here right now. Nothing was charged.';
  if (failure.code === 'DOLLAR_TIPS_CLOSED') return DOLLARS_CLOSED;
  if (failure.code === 'RATE_LIMITED')
    return 'That was a lot of tries. Please wait a minute, then try again.';
  if (failure.code === 'VALIDATION_FAILED')
    // This page already blocks amounts outside its range, so a refusal usually means the
    // recipient changed their amounts since it loaded (PR-012): ask for a refresh.
    return amountsChanged(rangeText);
  if (failure.code === 'PROFILE_NOT_FOUND')
    return 'This person can’t receive tips right now.';
  if (failure.code === 'PAYMENT_ACCOUNT_REQUIRED')
    return 'This person hasn’t finished setting up payments yet, so they can’t receive tips right now. Nothing was charged.';
  if (failure.code === 'PAYMENT_START_REJECTED')
    return 'The payment couldn’t be started, and nothing was charged. Please try again later.';
  if (failure.code === 'PROVIDER_OUTCOME_UNKNOWN') return START_UNKNOWN;
  if (failure.code === 'DEPENDENCY_UNAVAILABLE')
    return 'Our payment partner is unavailable right now. Nothing was charged. Please try again in a moment.';
  // TipMe's own fault, before any redirect to the payment partner: nothing was paid (Q2).
  return CONNECTION_COPY.ourSideTip;
};

/**
 * A Page Studio style's look for this form (spec 2026-11-17-page-studio-styles §13): class names
 * and tokens only. Amounts, fees, minimums, validation and checkout never change with it. Classic
 * is today's form, so it has no skin.
 */
export type TipSkin = Exclude<StudioStyleId, 'classic'>;

/** What the tip form needs to work, whatever it looks like. */
export type AppreciationFormOptions = {
  /** This copy's payment mode, read by the page on the server. */
  paymentMode: PaymentMode;
  recipient: string;
  handle: string;
  /** This page's amounts (PR-012): the standard ones, or a Pro page's own. */
  tipAmounts?: TipAmounts;
  /** What this page offers in dollars (ADR-0018), for a look that can switch to them. */
  dollars?: PublicDollarTips;
  /** A moment the recipient shared (announced beside the card): supporters may add their tip. */
  celebration?: { momentId: string; label: string };
  /** A person's own page has its own heading and wording, and a Tip bar on phones. */
  surface?: 'home' | 'profile';
  /**
   * The page is Pro and recognition is switched on (`PublicProfile.recognition`): once a name is
   * typed, offer "Let {name} recognise me next time". Older APIs send nothing: no tick box.
   */
  recognition?: boolean;
  /**
   * Tipping someone at a business (PR B4): the form is otherwise exactly the person's own. The tip
   * carries the membership as a label the server checks (and ignores when it no longer holds), and
   * this tab remembers the business for "Tip {name} again", only with the supporter's opt-in.
   */
  business?: {
    memberId: string;
    name: string;
    slug: string;
    /** The split agreed with the business (R2-C2), told before paying. */
    share?: { personKeepsPercent: number; businessPercent: number };
  };
  /**
   * A styled Studio page's skin: sets `data-skin` (its CSS styles the form), adds the "Custom"
   * choice that reveals the Other-amount field, and turns on the phone's sticky Tip bar, which
   * shows only once the in-page Tip button has scrolled away. No skin: today's form exactly.
   */
  skin?: TipSkin;
  /**
   * A page template's Tip wording (templates spec §8.1), resolved by the server (`tipWords`) only
   * while the page shows the template's style: Creator's line 1, or Professional's pill. The form
   * ships no word table (ruling T4-c). None: the skin's words.
   */
  tipWords?: TipWords;
};

/**
 * Everything the tip form does: its amounts, the quote, the one draft and its key, sending, and what
 * went wrong. The looks (appreciation-form.tsx, and the redesign's pub/tip-form.tsx) only draw it, so
 * amounts, fees, minimums, checks and checkout are the same in each.
 */
export function useAppreciationForm({
  paymentMode,
  recipient,
  handle,
  celebration,
  tipAmounts,
  dollars,
  surface = 'home',
  recognition = false,
  business,
  skin,
  tipWords,
}: AppreciationFormOptions) {
  const id = useId();
  const copy = paymentModeCopy(paymentMode);
  // The API refused as not open (switched off since this page loaded): close the form.
  const [closed, setClosed] = useState(false);
  // Naira until the supporter says their card is from another country: we don't guess (28 Dec 2026).
  const [chosenCurrency, setCurrency] = useState<TipCurrency>('NGN');
  const currency = dollars ? chosenCurrency : 'NGN';
  const optionsIn = (which: TipCurrency) =>
    which === 'USD' && dollars
      ? dollarOptions(dollars)
      : amountOptions(tipAmounts);
  const options = optionsIn(currency);
  const presets = options.presets;
  const layout = keyLayout(presets.map((preset) => preset.label));
  const [joining, setJoining] = useState(false);
  // Starts on the owner's NGN 2,000, or the preset closest to it. Only a starting point: a page view
  // quotes nothing, and `amount_selected` counts people, not defaults.
  const [selection, setSelection] = useState(
    options.defaultMinor === null ? '' : String(options.defaultMinor),
  );
  const choseAmount = useRef(false);
  // Measurement only: how the amount on screen was picked. A link's amount counts as preselected.
  const choiceMade = useRef<AmountChoiceMade>('preselected');
  const [custom, setCustom] = useState('');
  // A tip link's source tag (?src=, public API step 7), read once while the page hydrates: before
  // any effect, so ?src=qr is still in the address when analytics takes it away. Profile pages only.
  const [linkTag] = useState(() =>
    surface === 'profile' && typeof window !== 'undefined'
      ? parseTipLink(window.location.search, options.minMinor).tag
      : null,
  );
  // A tip link's starting amount (?amount=, whole naira at or above this page's minimum): the
  // matching key, or the typed field. After hydration, so the server's first paint stays as it was.
  // Only a starting point: the supporter can change it and the quote runs as always.
  useEffect(() => {
    if (surface !== 'profile') return;
    const { startMinor } = parseTipLink(
      window.location.search,
      options.minMinor,
    );
    if (startMinor === null) return;
    const preset = presets.some((p) => p.minor === startMinor);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the link's amount is read once after hydration, so the server's first paint matches
    setSelection(preset ? String(startMinor) : 'other');
    if (!preset)
      setCustom(new Intl.NumberFormat('en').format(startMinor / 100));
    // Once, on arrival: the link's words never come back after the supporter's own choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [message, setMessage] = useState('');
  // Whether the recipient may show this note on their page. Off by default, offered only while there
  // is a note, and dropped when the note is emptied, so a new note always asks again.
  const [noteMayShow, setNoteMayShow] = useState(false);
  const [payerName, setPayerName] = useState('');
  const [purpose, setPurpose] = useState<TipPurpose | ''>('');
  const [remember, setRemember] = useState(false);
  // "Let {name} recognise me next time": off by default, offered only with a name, and dropped
  // when the name is emptied, so a new name always asks again.
  const [recognise, setRecognise] = useState(false);
  const [error, setError] = useState('');
  // The minimum, said quietly while typing (public-boards PR 9, Q1): only after a 700 ms pause, so
  // typing 2,000 through 2, 20 and 200 is never scolded. Not on blur: a hint appearing as the
  // field loses focus to the Tip key would move the key under the pointer mid-click.
  // The typed text at the last pause: any keystroke after it means typing again.
  const [pausedAt, setPausedAt] = useState<string | null>(null);
  const typingPaused = pausedAt === custom;
  useEffect(() => {
    if (!custom) return;
    const timer = window.setTimeout(() => setPausedAt(custom), 700);
    return () => window.clearTimeout(timer);
  }, [custom]);
  // The optional details stay mounted when closed, so what was typed survives closing.
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [messageError, setMessageError] = useState('');
  const [nameError, setNameError] = useState('');
  const [quote, setQuote] = useState<QuoteState>({ kind: 'idle' });
  const [notice, setNotice] = useState('');
  // Whether the failed tip reached TipMe. Only one that never did may say "You haven't paid
  // anything" (states plan, Money-safety proofs): payment happens only on the partner's page,
  // after the redirect on success below.
  const [reachedUs, setReachedUs] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  // One key per draft (quote + message): retries and double taps reuse it, so one tip at most.
  const draftKey = useRef<string | null>(null);
  // The draft whose payment may have started (PROVIDER_OUTCOME_UNKNOWN). Sent again it is the same
  // tip, and only an answer about that tip clears it, so nothing in between may read as "not sent".
  const uncertainKey = useRef<string | null>(null);
  // A tap made offline is sent when the connection comes back (states plan, Task 16), with the
  // same draft. Anything that starts a new draft cancels it.
  const armed = useRef<(() => void) | null>(null);
  const disarm = () => {
    armed.current?.();
    armed.current = null;
  };
  const newDraft = () => {
    draftKey.current = null;
    disarm();
  };
  const latestQuote = useRef(0);
  // Counted once a page view: choosing a key clears the field, and typing again is the same person.
  const customCounted = useRef(false);
  const customField = useRef<HTMLInputElement>(null);
  // Whether the "Custom" choice (a style's skin only) was pressed with a pointer, not the keys.
  const customByPointer = useRef(false);
  const firstChoice = useRef<HTMLInputElement>(null);
  const messageField = useRef<HTMLTextAreaElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const onProfile = surface === 'profile';

  const { minimumRule } = options;
  const amount =
    selection === 'other'
      ? options.parse(custom)
      : (presets.find((preset) => String(preset.minor) === selection)?.minor ??
        null);

  // A skin's fixed Tip words (Creator's two lines, Professional's "Send a … tip"), with the amount
  // in its name (§6.5), or a template's wording. Recomputed from the amount as it changes: pure
  // arithmetic, no layout read (templates spec §8.1).
  const skinLabel = skin
    ? skinTipLabel(skin, amount, tipWords, currency)
    : null;
  // A template's pill: its words either side of the amount, or (null) the label alone.
  const pillAround =
    skinLabel?.text === undefined
      ? null
      : aroundAmount(skinLabel.text, amount, currency);

  const fetchQuote = async (minor: number) => {
    const request = ++latestQuote.current;
    setQuote({ kind: 'loading', amount: minor });
    // A read: a dropped connection is tried once more, quietly.
    const { result } = await sendWithOneRetry('tip-quote', () =>
      currency === 'USD'
        ? quoteDollarTip(handle, minor)
        : quoteTip(handle, minor, business?.memberId),
    );
    if (request !== latestQuote.current) return null;
    draftKey.current = null;
    if (!result.ok) {
      if (result.code === 'TIPPING_NOT_OPEN') setClosed(true);
      setQuote({
        kind: 'failed',
        amount: minor,
        message: failureMessage(result, options.rangeText, recipient),
      });
      return null;
    }
    setQuote({ kind: 'ready', quote: result.data });
    return result.data;
  };

  // Back from the provider page may restore this page from the back/forward cache mid-submit.
  // Keep the draft key: tapping Tip again replays the same tip, never a second one.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setSubmitting(false);
    };
    addEventListener('pageshow', restored);
    return () => removeEventListener('pageshow', restored);
  }, []);

  // The answer on screen belongs to the amount chosen now. A ready quote for this amount, with its
  // draft key, is what a retry replays, so a retried tip is never a second one.
  const shown: QuoteState =
    amount === null ||
    quote.kind === 'idle' ||
    (quote.kind === 'ready'
      ? Number(quote.quote.charge?.tipMinor ?? quote.quote.tipMinor) !== amount
      : quote.amount !== amount)
      ? { kind: 'idle' }
      : quote;

  // Nothing reached TipMe, so the slip's safe line holds. The send is armed once.
  const waitForConnection = () => {
    disarm();
    setReachedUs(false);
    setNotice(CONNECTION_COPY.tipOffline);
    armed.current = onReconnect(window, () => {
      armed.current = null;
      form.current?.requestSubmit();
    });
  };
  // A new amount is a new draft: an armed send never goes with an amount it wasn't tapped for.
  useEffect(() => disarm, [amount]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    // A phone's Go key, with the Tip bar and its total stepped aside for the keyboard: bring them
    // back rather than start anything the person can't see.
    const bar = form.current?.querySelector('.composer-action');
    const field = document.activeElement;
    if (
      bar &&
      getComputedStyle(bar).position === 'fixed' &&
      field instanceof HTMLElement &&
      field.matches('input:not([type="radio"], [type="checkbox"]), textarea')
    ) {
      field.blur();
      return;
    }
    track('tip_cta_clicked', { surface: 'profile', handle });
    if (!amount) {
      setError(
        selection === 'other'
          ? minimumRule
          : 'Choose an amount or enter your own.',
      );
      if (selection === 'other') customField.current?.focus();
      else (firstChoice.current ?? customField.current)?.focus();
      return;
    }
    setError('');
    setNotice('');
    // The API's own limits (the fields stop there too). An error in the closed details opens them.
    const tooLongMessage = message.trim().length > MESSAGE_LIMIT;
    const tooLongName = payerName.trim().length > NAME_LIMIT;
    setMessageError(
      tooLongMessage ? `Keep your message to ${MESSAGE_LIMIT} characters.` : '',
    );
    setNameError(
      tooLongName ? `Keep your name to ${NAME_LIMIT} characters.` : '',
    );
    if (tooLongMessage || tooLongName) {
      flushSync(() => setExtrasOpen(true));
      (tooLongMessage ? messageField : nameField).current?.focus();
      return;
    }
    // Offline at the tap: send nothing now, say so, and send this same draft on reconnect.
    if (!navigator.onLine) {
      if (uncertainKey.current && uncertainKey.current === draftKey.current)
        setNotice(CHECK_UNREACHED);
      else waitForConnection();
      return;
    }
    // Never pay without a current server quote for exactly this amount.
    // Disabled from here on, so a double tap starts one tip.
    setSubmitting(true);
    const current =
      shown.kind === 'ready' ? shown.quote : await fetchQuote(amount);
    if (!current) {
      setSubmitting(false);
      return;
    }
    // The button says exactly what is charged. If the server ever disagrees, charge nothing.
    if (
      currency === 'USD'
        ? !quotedInDollars(current.charge, amount)
        : current.charge ||
          Number(current.tipMinor) !== amount ||
          Number(current.payerTotalMinor) !== amount
    ) {
      latestQuote.current += 1;
      draftKey.current = null;
      setQuote({ kind: 'failed', amount, message: AMOUNT_MISMATCH });
      setSubmitting(false);
      return;
    }
    draftKey.current ??= newIdempotencyKey();
    const trimmed = message.trim();
    // The key for this recipient is made and kept only now, when it is about to be sent. If this
    // browser can't keep it, none is sent: the tip goes ahead unrecognised.
    let supporterKey: string | null = null;
    if (recognition && recognise && payerName.trim()) {
      try {
        supporterKey = supporterKeyFor(localStorage, handle, true);
      } catch {
        supporterKey = null;
      }
    }
    const key = draftKey.current;
    const campaign =
      surface === 'profile' ? campaignFromPath(location.pathname) : undefined;
    // Only where this visit's page view was counted (never a team tip or a preview), and only when
    // the browser allows measuring. It changes nothing about the tip.
    const channel = business ? undefined : visitChannel(handle);
    // The same key and body: the API replays the original tip for it (intents.ts), so the quiet
    // second try can never start a second tip.
    const body = {
      quoteId: current.quoteId,
      ...(trimmed ? { message: trimmed } : {}),
      ...(trimmed && noteMayShow ? { noteMayShow: true as const } : {}),
      ...(purpose ? { purpose } : {}),
      ...(payerName.trim() ? { payerDisplayLabel: payerName.trim() } : {}),
      ...(supporterKey ? { supporterKey } : {}),
      ...(joining && celebration
        ? { celebrationMomentId: celebration.momentId }
        : {}),
      ...(business ? { businessMemberId: business.memberId } : {}),
      // Campaign Studio: the link ending this page was opened from (never shown to the supporter).
      ...(campaign ? { campaign } : {}),
      // The tip link's source tag, for the page owner (never shown to the supporter).
      ...(linkTag ? { tag: linkTag } : {}),
    };
    const measured = channel
      ? { ...body, measure: { amountChoice: choiceMade.current, channel } }
      : null;
    const ownEmail = readOwnEmail();
    let { result } = await sendWithOneRetry('tip-intent', () =>
      createTip(key, measured ?? body),
    );
    // An API copy from before `measure` (during a release, or after a rollback with this page still
    // open) refuses the whole body for it, before storing anything. The measure must never cost the
    // tip: send the same draft and key once more without it, and take that answer whatever it is.
    if (
      measured &&
      !result.ok &&
      result.status === 400 &&
      result.code === 'VALIDATION_FAILED'
    )
      result = await createTip(key, body);
    if (result.ok) {
      uncertainKey.current = null;
      try {
        // The receipt token stays in this tab: it never travels through the provider's pages.
        sessionStorage.setItem(
          statusTokenKey(result.data.tipId),
          result.data.statusToken,
        );
        sessionStorage.setItem(
          pendingTipKey(result.data.tipId),
          JSON.stringify({
            optIn: remember,
            handle,
            ...(business ? { business: business.slug } : {}),
          }),
        );
      } catch {
        // Without session storage the receipt needs its full link; the tip itself still works.
      }
      await handOverEmail(result.data.tipId, ownEmail);
      track('payment_started', { surface: 'checkout', handle });
      location.assign(
        withToken(
          result.data.checkoutUrl,
          result.data.tipId,
          result.data.statusToken,
        ),
      );
      return;
    }
    setSubmitting(false);
    if (result.code === 'PROVIDER_OUTCOME_UNKNOWN') uncertainKey.current = key;
    if (uncertainKey.current === key && result.code !== 'TIPPING_NOT_OPEN') {
      setReachedUs(true);
      if (result.code !== 'TIP_NOT_PAYABLE') {
        setNotice(result.code === 'NETWORK' ? CHECK_UNREACHED : START_UNKNOWN);
        return;
      }
      // That tip is over and never opened a payment: a fresh quote, and a new tip on the next tap.
      uncertainKey.current = null;
      if (await fetchQuote(amount)) setNotice(START_ENDED);
      return;
    }
    if (result.code === 'NETWORK' && !navigator.onLine) {
      // The retry found the connection gone: the same draft goes when it is back.
      waitForConnection();
      return;
    }
    if (result.code === 'TIPPING_NOT_OPEN') {
      setClosed(true);
      return;
    }
    if (
      result.code === 'QUOTE_EXPIRED' ||
      result.code === 'QUOTE_ALREADY_USED'
    ) {
      // Nothing is charged without the supporter's tap. If the refresh itself fails, the quote area
      // already says why.
      if (await fetchQuote(amount)) {
        setReachedUs(true);
        setNotice(QUOTE_STALE);
      }
      return;
    }
    setReachedUs(result.code !== 'NETWORK');
    setNotice(failureMessage(result, options.rangeText, recipient));
  };

  // On a phone the Tip bar can be pressed from anywhere on the page: bring a problem into view,
  // above the bar (the page's scroll padding), however far away the supporter was.
  const problem =
    error ||
    messageError ||
    nameError ||
    notice ||
    (shown.kind === 'failed' ? shown.message : '');
  useEffect(() => {
    if (!onProfile || !problem) return;
    form.current
      ?.querySelector('.tm-slip, .tm-field-error')
      ?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [onProfile, problem]);

  useEndTyping(onProfile);

  // Scroll padding and page padding follow the bar's real height: a notice or a failed quote
  // makes it taller, and the Report link must still clear it.
  useEffect(() => {
    const bar = form.current?.querySelector(
      skin ? '.tip-bar' : '.composer-action',
    );
    if (!onProfile || !bar) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      root.style.setProperty(
        '--tip-bar',
        `${bar.getBoundingClientRect().height}px`,
      );
    });
    observer.observe(bar);
    const stopClearing = keepClearOfBar(bar);
    return () => {
      observer.disconnect();
      stopClearing();
      root.style.removeProperty('--tip-bar');
    };
  }, [onProfile, closed, skin]);

  // A styled page's sticky Tip bar (§8): shown once the in-page Tip button scrolls away, hidden
  // while it is on screen, while any other Tip action the page marks `data-tip-cta` is on screen
  // (Horizon's "Send a tip" over its cover), and while the page's name is (ruling AA: the bar never
  // covers the name, e.g. under a tall cover). Both are looked up in this form's own page. The
  // server sends no data-bar, and CSS
  // keeps the bar out of sight until this sets it, so it never paints over the page before the
  // script runs (and without JavaScript there is none). The attribute is written straight to the
  // form, so scrolling never re-renders it.
  useEffect(() => {
    const host = form.current;
    const tip = host?.querySelector('.composer-action .composer-submit');
    if (!skin || !host || !tip || typeof IntersectionObserver === 'undefined')
      return;
    const seen = new Map<Element, boolean>();
    // Where the site header stays at the top of the screen (over a styled page's cover,
    // frame.css), a Tip under it is out of sight: its strip is left out of the screen here.
    const header = document.querySelector<HTMLElement>('.site-header');
    const under =
      header && getComputedStyle(header).position === 'sticky'
        ? header.offsetHeight
        : 0;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          seen.set(entry.target, entry.isIntersecting);
        host.dataset.bar = [...seen.values()].some(Boolean)
          ? 'hidden'
          : 'shown';
      },
      { rootMargin: `-${under}px 0px 0px 0px` },
    );
    const page = host.closest('.studio') ?? document;
    for (const target of [
      tip,
      ...page.querySelectorAll('[data-tip-cta], .studio-name'),
    ])
      observer.observe(target);
    return () => observer.disconnect();
  }, [skin, closed]);

  // Tipping closed since this page loaded: the announcement beside the form goes with it.
  useEffect(() => {
    if (!closed) return;
    const announcement = document.querySelector<HTMLElement>(
      '.profile-celebration',
    );
    if (announcement) announcement.hidden = true;
  }, [closed]);

  // The tipping panel stays in view (CSS, sticky) only while it fits the window: a taller one
  // scrolls with the page, or its Tip button would stay below the fold. Opening the details can
  // make it taller while it is stuck: the scroll moves with it, so what is on screen stays put.
  useEffect(() => {
    const panel = form.current?.closest<HTMLElement>('[data-tip-panel]');
    if (!onProfile || !panel) return;
    const measure = () => {
      if (!matchMedia('(min-width: 861px)').matches) {
        panel.removeAttribute('data-taller-than-window');
        return;
      }
      const taller = panel.offsetHeight + PANEL_MARGIN_PX > innerHeight;
      if (taller === panel.hasAttribute('data-taller-than-window')) return;
      const before = panel.getBoundingClientRect().top;
      panel.toggleAttribute('data-taller-than-window', taller);
      const keepInPlace = () => {
        const moved = panel.getBoundingClientRect().top - before;
        if (moved) scrollBy({ top: moved, behavior: 'instant' });
      };
      keepInPlace();
      // The browser's scroll anchoring may nudge the page once more on the next layout.
      requestAnimationFrame(keepInPlace);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      removeEventListener('resize', measure);
      panel.removeAttribute('data-taller-than-window');
    };
  }, [onProfile, closed]);

  // A typed amount that is only too small: the field says "below 2,000" and the key at the minimum
  // lights up (states plan, Task 9). A mistyped one gets the line alone.
  const belowMinimum =
    selection === 'other' && Boolean(error) && options.belowMinimum(custom);
  // The same words as the error, as a hint (not an alert, no red edge) until Tip is pressed.
  const minimumHint =
    selection === 'other' &&
    !error &&
    typingPaused &&
    options.belowMinimum(custom);

  /** The controls' own answers, one place for every look of this form. */
  const choosePreset = (minor: number) => {
    setSelection(String(minor));
    choseAmount.current = true;
    choiceMade.current = 'tapped';
    setCustom('');
    setError('');
    track('amount_selected', { surface: 'profile', handle });
  };
  // Tapping the amount already shown is a choice too.
  const tapPreset = (minor: number) => {
    // A different amount is counted by choosePreset; this is only the one already shown.
    if (choseAmount.current || selection !== String(minor)) return;
    choseAmount.current = true;
    choiceMade.current = 'tapped';
    track('amount_selected', { surface: 'profile', handle });
  };
  // A look with a choice that reveals the typed amount ("Custom", "Other").
  const chooseTyped = () => {
    flushSync(() => {
      setSelection('other');
      choseAmount.current = true;
      choiceMade.current = 'tapped';
      setError('');
    });
    // A tap or click goes on to the field; arrowing through the choices keeps
    // focus in the group (WCAG 3.2.2).
    if (customByPointer.current) customField.current?.focus();
    customByPointer.current = false;
  };
  // Already on it (a link's amount): the tap is a choice too.
  const tapTyped = () => {
    if (choiceMade.current === 'preselected') choiceMade.current = 'tapped';
  };
  /** On the group of such a look: whether its typed choice was pressed with a pointer. */
  const typedChoiceGroup = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      customByPointer.current = Boolean(
        (event.target as Element)
          .closest('label')
          ?.querySelector('input[value="other"]'),
      );
    },
    onKeyDown: () => {
      customByPointer.current = false;
    },
  };
  // The amount chosen in each currency, for coming back to it.
  const left = useRef<
    Partial<Record<TipCurrency, { selection: string; custom: string }>>
  >({});
  /** The same tip in the other currency: another amount, and every word already typed. */
  const chooseCurrency = (next: TipCurrency) => {
    if (next === currency) return;
    left.current[currency] = { selection, custom };
    const back = left.current[next];
    setCurrency(next);
    setSelection(back?.selection ?? String(optionsIn(next).defaultMinor ?? ''));
    setCustom(back?.custom ?? '');
    setError('');
    setNotice('');
    // An answer on its way is for the other currency.
    latestQuote.current += 1;
    setQuote({ kind: 'idle' });
    newDraft();
  };
  const typeAmount = (value: string) => {
    if (!customCounted.current && value) {
      customCounted.current = true;
      track('custom_amount_entered', { surface: 'profile', handle });
    }
    setSelection('other');
    choseAmount.current = true;
    choiceMade.current = 'typed';
    setCustom(value);
    setError('');
  };
  const choosePurpose = (value: string) => {
    const selected = purposeOptions.find((option) => option.value === value);
    setPurpose(selected?.value ?? '');
    newDraft();
  };
  const typeMessage = (value: string) => {
    // That someone started a note, never what it says.
    if (!message && value)
      track('message_started', { surface: 'profile', handle });
    setMessage(value);
    if (!value.trim()) setNoteMayShow(false);
    setMessageError('');
    newDraft();
  };
  const typeName = (value: string) => {
    setPayerName(value);
    if (!value.trim()) setRecognise(false);
    setNameError('');
    newDraft();
  };
  // On a slow phone the form is on screen before this script runs, and it goes on showing what was
  // typed or tapped in that time. Take it as theirs: otherwise the page shows one amount and Tip
  // sends the preselected one, and a note is left out. After the link's amount above, which the
  // person's own choice beats.
  useEffect(() => {
    const typed = customField.current?.value;
    const tapped = form.current?.querySelector<HTMLInputElement>(
      'fieldset input[type="radio"]:checked',
    )?.value;
    const preset = presets.find((p) => String(p.minor) === tapped);
    if (typed) typeAmount(typed);
    else if (tapped === 'other') {
      setSelection('other');
      choseAmount.current = true;
      choiceMade.current = 'tapped';
    } else if (preset && tapped !== selection) choosePreset(preset.minor);
    if (messageField.current?.value) typeMessage(messageField.current.value);
    if (nameField.current?.value) typeName(nameField.current.value);
    // Once, on arrival: from here on the controls answer for themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** A tick box whose answer goes with the tip, so ticking it starts a new draft. */
  const chooseNoteMayShow = (on: boolean) => {
    setNoteMayShow(on);
    newDraft();
  };
  const chooseRecognise = (on: boolean) => {
    setRecognise(on);
    newDraft();
  };
  const chooseJoining = (on: boolean) => {
    setJoining(on);
    newDraft();
  };
  // The page's split first; a quote's own (the server's word at quote time) replaces it.
  const disclosed =
    shown.kind === 'ready' && shown.quote.share
      ? shown.quote.share
      : business?.share
        ? { ...business.share, businessName: business.name }
        : null;
  return {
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
  };
}
