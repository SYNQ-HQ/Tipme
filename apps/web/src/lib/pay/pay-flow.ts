import type {
  TipPaymentOpened,
  TipPaymentView,
  TipStatusState,
} from '@tipme/contracts';
import type { ApiResult } from '../api-client.ts';
import { nextCheckDelay } from '../status-polling.ts';

// TipMe's own payment page as a state machine (spec 2026-12-22-own-checkout-design), framework-free so
// every rule is unit-tested (apps/web/test/pay-flow.test.mjs). Two rules above all: the browser's word
// is never success (only our API's status opens the receipt), and once money may have moved, the page
// never offers to pay again without asking first. The payment's secret stays in here: it is not part
// of the state the page draws from.

export type PayMethod = 'card' | 'bank_transfer';

/** What the rules read of a tip or a gift; each page draws the rest of its own. */
export type PayView = Pick<
  TipPaymentView,
  | 'state'
  | 'currency'
  | 'totalMinor'
  | 'refundFeeMinor'
  | 'methods'
  | 'now'
  | 'payment'
  | 'scriptUrl'
  | 'charge'
>;

/** The partner's checkout object, as far as this page uses it. */
export interface PartnerCheckout {
  readonly email?: string | null;
  readonly instructions?: unknown;
  on(
    type: 'processing' | 'succeeded' | 'failed' | 'error' | 'change',
    handler: (detail: PartnerEvent) => void,
  ): void;
  updateCurrency(currency: string): Promise<unknown>;
  updatePaymentMethod(method: PayMethod): Promise<unknown>;
  updateEmail(email: string): Promise<unknown>;
  confirm(): Promise<PartnerAnswer>;
  cancelPayment(): Promise<unknown>;
}
interface PartnerEvent {
  error?: { message?: string };
  verification?: { type?: string } | null;
  instructions?: unknown;
}
interface PartnerAnswer {
  error?: { message?: string };
  status?: string;
  paymentIntent?: { status?: string };
  instructions?: unknown;
}
export interface PartnerScript<C extends PartnerCheckout = PartnerCheckout> {
  initCheckout(clientSecret: string): Promise<C>;
}

export type PayStage =
  | 'loading'
  /** Choosing how to pay; the card boxes may still be loading. */
  | 'form'
  | 'working'
  /** The bank asks for a PIN or a code. */
  | 'step'
  | 'getting'
  | 'transfer'
  | 'sent'
  | 'ask'
  | 'expired'
  | 'lost'
  | 'confirming'
  | 'fallback'
  | 'hold'
  /** Gifts only: the organisation, or this purpose, stopped taking them since it was started. */
  | 'closed'
  | 'old'
  | 'paid'
  | 'unopened'
  | 'net'
  | 'key';

export interface TransferDetails {
  bank: string;
  accountNumber: string;
  accountName: string;
  /** When it stops working, on this device's clock. */
  until: number;
}

export interface PayState<V extends PayView = TipPaymentView> {
  stage: PayStage;
  view: V | null;
  method: PayMethod;
  /** Pay can work: the partner is ready, with its card boxes when paying by card. */
  boxes: boolean;
  note: 'email' | 'card' | 'declined' | null;
  /** The partner has the email, which can't be changed any more. */
  emailSent: string | null;
  step: 'pin' | 'code';
  /** Working or confirming for longer than usual. */
  long: boolean;
  transfer: TransferDetails | null;
  /** The partner would not cancel the payment under way. */
  refused: boolean;
  /** Cancelling, or checking after a lost connection. */
  busy: boolean;
  /** Leaving for the partner's own page: ready to be pressed, or on its way. */
  away: 'ready' | 'going' | null;
}

/** Kept in this tab so a reload knows what was under way. Says nothing private. */
export type PayFlag = 'transfer' | 'accepted';

export interface PayFlowDeps<
  C extends PartnerCheckout = PartnerCheckout,
  V extends PayView = TipPaymentView,
> {
  /** The tip, or the gift with its own `receiptPath`. */
  tipId: string;
  /** Where the receipt is: the tip's, unless said. */
  receiptPath?: string | undefined;
  /**
   * The page says what a refund keeps back, so before leaving for the partner's own page it stays
   * until the person presses (`leave`), when there is something to say.
   */
  waits?: boolean | undefined;
  readPayment(): Promise<ApiResult<V>>;
  openPayment(ui: 'embedded' | 'hosted'): Promise<ApiResult<TipPaymentOpened>>;
  readStatus(): Promise<ApiResult<{ state: TipStatusState }>>;
  loadScript(url: string): Promise<PartnerScript<C>>;
  mountBank(checkout: C): Promise<void>;
  /** `one`: the partner's single card box, the one it has for dollars; else its three. */
  mountBoxes(checkout: C, one: boolean): Promise<void>;
  clearBoxes(): void;
  go(url: string): void;
  /** Away without leaving this page in the history: Back returns to the tip, not to a dead end. */
  replace(url: string): void;
  online(): boolean;
  readFlag(): PayFlag | null;
  writeFlag(flag: PayFlag | null): void;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
}

const SECOND = 1000;
/** Then the partner's own page is used (spec, "Opening the payment"). */
const SCRIPT_WAIT_MS = 8 * SECOND;
const READY_WAIT_MS = 15 * SECOND;
const WORKING_LONG_MS = 20 * SECOND;
/** A card takes 7 to 9 s; with no answer after this long, the connection is taken as lost. */
const WORKING_LOST_MS = 90 * SECOND;
/** An error in words we don't know: the partner's own "failed" or "succeeded" may be a moment behind. */
const ANSWER_WAIT_MS = 2 * SECOND;
const CONFIRMING_LONG_MS = 30 * SECOND;
const TRANSFER_CHECK_MS = 5 * SECOND;
const EXPIRED_CHECK_MS = 15 * SECOND;
/** An uncertain start may be recorded by a signed event meanwhile. */
const UNSURE_WAITS_MS = [1, 2, 3, 4].map((n) => n * SECOND);

export const isEmail = (value: string): boolean =>
  /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value.trim());

/** Whether the partner's decimal amount is exactly ours, digit for digit: never rounded. */
export function amountMatches(amount: unknown, totalMinor: string): boolean {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(
    typeof amount === 'number' ? String(amount) : ((amount as string) ?? ''),
  );
  if (!match) return false;
  const decimals = (match[2] ?? '').padEnd(2, '0');
  if (!/^0*$/.test(decimals.slice(2))) return false;
  return BigInt(`${match[1]}${decimals.slice(0, 2)}`).toString() === totalMinor;
}

/** The partner writes UTC without saying so; a time with a zone is read as written. */
export function untilOf(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const zoned = /(?:z|[+-]\d\d:?\d\d)$/i.test(value) ? value : `${value}Z`;
  const time = Date.parse(zoned);
  return Number.isFinite(time) ? time : null;
}

const DONE: ReadonlySet<string> = new Set(['paid', 'collected']);
const OVER: ReadonlySet<string> = new Set(['declined', 'cancelled']);
const PAYING: ReadonlySet<PayStage> = new Set(['working', 'getting', 'step']);
const WATCHED: ReadonlySet<PayStage> = new Set([
  'transfer',
  'sent',
  'ask',
  'expired',
]);

const START: PayState<never> = {
  stage: 'loading',
  view: null,
  method: 'card',
  boxes: false,
  note: null,
  emailSent: null,
  step: 'code',
  long: false,
  transfer: null,
  refused: false,
  busy: false,
  away: null,
};

/** What a page needs of the flow: the same calls, whatever is being paid. */
export type PayFlow<V extends PayView = TipPaymentView> = ReturnType<
  typeof createPayFlow<PartnerCheckout, V>
>;

export function createPayFlow<
  C extends PartnerCheckout,
  V extends PayView = TipPaymentView,
>(deps: PayFlowDeps<C, V>) {
  let state: PayState<V> = START;
  const listeners = new Set<() => void>();
  /** Counts starts; work from an older one, or after stop(), is dropped. */
  let run = 0;
  let checkout: C | null = null;
  /** This device's clock minus the server's. */
  let skew = 0;
  /** Changes to the way to pay run one after another. */
  let queue: Promise<void> = Promise.resolve();
  let sawProcessing = false;
  let leaving = false;
  /** The partner's own page, once known, while this one waits to be pressed. */
  let awayUrl: string | null = null;
  const timers = new Map<string, unknown>();

  const set = (patch: Partial<PayState<V>>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  /** Read afresh after waiting, when the stage may have moved. */
  const flowStage = (): PayStage => state.stage;
  const cancel = (name: string) => {
    const timer = timers.get(name);
    if (timer !== undefined) deps.clearTimeout(timer);
    timers.delete(name);
  };
  const after = (name: string, ms: number, fn: () => void) => {
    cancel(name);
    timers.set(
      name,
      deps.setTimeout(() => {
        timers.delete(name);
        fn();
      }, ms),
    );
  };
  const quiet = () => {
    for (const name of [...timers.keys()]) cancel(name);
  };
  /** Moves to a stage; what belonged to the last one is dropped. */
  const to = (stage: PayStage, patch: Partial<PayState<V>> = {}) => {
    for (const name of ['long', 'lost']) cancel(name);
    set({
      stage,
      note: null,
      long: false,
      refused: false,
      busy: false,
      ...patch,
    });
  };
  const within = <T>(ms: number, work: Promise<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      const timer = deps.setTimeout(() => reject(new Error('too slow')), ms);
      const done = () => deps.clearTimeout(timer);
      work.then(
        (value) => (done(), resolve(value)),
        (error: unknown) => (done(), reject(error as Error)),
      );
    });

  const receipt = () => {
    if (leaving) return;
    leaving = true;
    quiet();
    deps.writeFlag(null);
    deps.go(deps.receiptPath ?? `/tip/${deps.tipId}`);
  };

  // --- What our API says ---------------------------------------------------------------------------

  /** One status read. True when the tip is finished and the page has moved on. */
  const settled = async (
    mine: number,
  ): Promise<'left' | 'open' | 'unknown'> => {
    const result = await deps.readStatus();
    if (mine !== run || leaving) return 'left';
    if (!result.ok) return 'unknown';
    const { state: tip } = result.data;
    if (!DONE.has(tip) && !OVER.has(tip)) return 'open';
    if (state.stage === 'form') {
      quiet();
      to(DONE.has(tip) ? 'paid' : 'old');
    } else receipt();
    return 'left';
  };

  /** Asks our API until it is finished, or for as long as a receipt would. */
  const poll = (delay: (reads: number, elapsed: number) => number | null) => {
    const mine = run;
    const started = deps.now();
    let reads = 0;
    const next = () => {
      const ms = delay(reads, deps.now() - started);
      if (ms === null) return;
      after('poll', ms, () => {
        reads += 1;
        void settled(mine).then((found) => {
          if (found !== 'left' && mine === run) next();
        });
      });
    };
    next();
  };

  /** The payment was taken: only our API's status can say it is paid. */
  const accepted = (long = false) => {
    if (leaving) return;
    cancel('expiry');
    deps.writeFlag('accepted');
    to('confirming', { long, transfer: null });
    if (!long) after('long', CONFIRMING_LONG_MS, () => set({ long: true }));
    poll(nextCheckDelay);
  };

  /** A payment that takes no more money: taken and not confirmed yet, or its time is over. */
  const closed = (view: V) => {
    if (DONE.has(view.state)) return to('paid');
    if (OVER.has(view.state)) return to('old');
    const flag = deps.readFlag();
    const { ui, expiresAt } = view.payment;
    const over =
      expiresAt === null || Date.parse(expiresAt) <= deps.now() - skew;
    if (flag === 'accepted' || (ui === 'embedded' && !over))
      return accepted(true);
    if (flag === 'transfer') {
      to('expired');
      return poll(() => EXPIRED_CHECK_MS);
    }
    to('old');
  };

  const fail = async (
    mine: number,
    { status, code }: { status: number; code: string },
  ) => {
    switch (code) {
      case 'TIPPING_NOT_OPEN':
      case 'PAGE_PAUSED':
      case 'PAYMENT_ACCOUNT_REQUIRED':
      case 'PAYMENT_START_REJECTED':
      case 'DOLLAR_TIPS_CLOSED':
      case 'GIVING_NOT_OPEN':
      case 'GIVING_COLLECTION_NOT_CHOSEN':
        return to('hold');
      case 'GIVING_NOT_TAKING_GIFTS':
      case 'GIVING_CATEGORY_NOT_FOUND':
      case 'GIVING_AMOUNT_TOO_SMALL':
      case 'GIVING_AMOUNT_TOO_LARGE':
        return to('closed');
      case 'QUOTE_EXPIRED':
        return to('old');
      case 'PROVIDER_OUTCOME_UNKNOWN':
        return to('unopened');
      case 'TIP_NOT_PAYABLE':
      case 'GIFT_NOT_PAYABLE': {
        // Paid, taken, or out of time: read again to say which.
        const fresh = await deps.readPayment();
        if (mine !== run) return;
        if (!fresh.ok) return to('net');
        set({ view: fresh.data });
        return closed(fresh.data);
      }
      default:
        // After a lost connection the payment may have gone through: never "nothing was started".
        if (state.stage === 'lost' && status !== 404)
          return set({ busy: false });
        return to(status === 404 ? 'key' : 'net');
    }
  };

  // --- Opening ------------------------------------------------------------------------------------

  const open = async (mine: number, ui: 'embedded' | 'hosted') => {
    for (const wait of [...UNSURE_WAITS_MS, null]) {
      const result = await deps.openPayment(ui);
      if (mine !== run) return null;
      if (result.ok) return result.data;
      if (result.code !== 'PROVIDER_OUTCOME_UNKNOWN' || wait === null) {
        await fail(mine, result);
        return null;
      }
      await new Promise<void>((resolve) => after('unsure', wait, resolve));
      if (mine !== run) return null;
    }
    return null;
  };

  const leave = () => {
    if (leaving || awayUrl === null) return;
    leaving = true;
    set({ away: 'going' });
    deps.replace(awayUrl);
  };

  const away = (url: string) => {
    if (leaving) return;
    awayUrl = url;
    to('fallback', { away: 'ready' });
    if (!deps.waits || !state.view?.refundFeeMinor) leave();
  };

  /** The form can't be used here: the partner's own page, the same tip and amount. */
  const hosted = async (mine: number) => {
    // A dollar charge is taken on this page only (ADR-0018): the other page would offer naira.
    if (state.view?.charge) return to('net');
    to('fallback');
    const opened = await open(mine, 'hosted');
    if (!opened) return;
    if (opened.ui === 'hosted') away(opened.checkoutUrl);
    // Already opened for this page, in another tab or before a reload: it can't move there.
    else to('net');
  };

  const start = async (known = true) => {
    const mine = ++run;
    quiet();
    checkout = null;
    leaving = false;
    awayUrl = null;
    queue = Promise.resolve();
    state = { ...START };
    if (!known) return to('key');
    to('loading');
    const read = await deps.readPayment();
    if (mine !== run) return;
    if (!read.ok) return fail(mine, read);
    const view = read.data;
    skew = deps.now() - Date.parse(view.now);
    if (!Number.isFinite(skew)) skew = 0;
    const flag = deps.readFlag();
    const card = view.methods.includes('card');
    set({
      view,
      method: card && flag !== 'transfer' ? 'card' : 'bank_transfer',
    });
    if (DONE.has(view.state) || OVER.has(view.state)) return closed(view);
    if (!view.payment.open && view.payment.ui) return closed(view);
    if (flag === 'accepted') return accepted(true);
    if (
      view.charge &&
      (view.payment.ui === 'hosted' || !view.scriptUrl || !card)
    )
      return to('hold');
    if (view.payment.ui === 'hosted' || !view.scriptUrl) return hosted(mine);
    to('form', { boxes: false });
    let script: PartnerScript<C>;
    try {
      script = await within(SCRIPT_WAIT_MS, deps.loadScript(view.scriptUrl));
    } catch {
      if (mine === run) await hosted(mine);
      return;
    }
    if (mine !== run) return;
    await begin(mine, script);
  };

  /** Opens the payment (or reads the one open) and gives it to the partner's script. */
  let loaded: PartnerScript<C> | null = null;
  const begin = async (mine: number, script: PartnerScript<C>) => {
    loaded = script;
    const opened = await open(mine, 'embedded');
    if (!opened) return;
    if (opened.ui === 'hosted' && state.view?.charge) return to('hold');
    if (opened.ui === 'hosted') return away(opened.checkoutUrl);
    try {
      const made = await within(
        READY_WAIT_MS,
        script.initCheckout(opened.clientSecret),
      );
      if (mine !== run) return;
      checkout = made;
      sawProcessing = false;
      listen(made);
      set({ emailSent: made.email || null });
      if (made.instructions) return show(made.instructions);
      if (state.stage !== 'form') to('form', { boxes: false });
      await places(mine, made);
      // A transfer was under way and the partner hands nothing back: ask it for the account again.
      if (
        state.stage === 'form' &&
        deps.readFlag() === 'transfer' &&
        state.emailSent
      )
        await pay('');
    } catch {
      if (mine !== run) return;
      if (state.stage === 'form') to('net');
      else if (state.stage === 'lost') set({ busy: false });
    }
  };

  /** Gives the partner a place for the bank's step, then its card boxes: the form was drawn anew. */
  const places = async (mine: number, made: C) => {
    await within(READY_WAIT_MS, deps.mountBank(made));
    if (mine === run && checkout === made) await select();
  };

  /** Tells the partner the way chosen last, then draws its card boxes for a card. */
  const select = (): Promise<void> => {
    const mine = run;
    const wanted = state.method;
    const target = checkout;
    if (!target) return queue;
    set({ boxes: false });
    queue = queue
      .then(async () => {
        const stale = () =>
          mine !== run || checkout !== target || state.method !== wanted;
        if (stale()) return;
        deps.clearBoxes();
        const abroad = Boolean(state.view?.charge);
        await target.updateCurrency(abroad ? 'USD' : 'NGN');
        if (stale()) return;
        await target.updatePaymentMethod(wanted);
        if (stale()) return;
        if (wanted === 'card') await deps.mountBoxes(target, abroad);
        if (!stale()) set({ boxes: true });
      })
      .catch(() => {
        if (mine === run && checkout === target && state.stage === 'form')
          to('net');
      });
    return queue;
  };

  // --- Paying -------------------------------------------------------------------------------------

  const listen = (made: C) => {
    const mine = run;
    const on = (
      type: Parameters<C['on']>[0],
      handler: (detail: PartnerEvent) => void,
    ) =>
      made.on(type, (detail) => {
        if (mine === run && checkout === made && !leaving)
          handler(detail ?? {});
      });
    on('processing', () => {
      sawProcessing = true;
    });
    on('succeeded', () => {
      if (state.stage !== 'confirming') accepted();
    });
    on('failed', () => refusedByBank());
    on('error', () => {
      if (PAYING.has(state.stage) && sawProcessing) lost();
    });
    on('change', ({ verification, instructions }) => {
      if (verification && PAYING.has(state.stage)) {
        const step = /pin/i.test(verification.type ?? '') ? 'pin' : 'code';
        // Asked, so it isn't lost: the bank's step has its own time.
        cancel('lost');
        if (state.stage !== 'step' || state.step !== step) to('step', { step });
      } else if (verification === null && state.stage === 'step') working();
      if (instructions && state.stage === 'getting') show(instructions);
    });
  };

  const working = () => {
    to(state.method === 'card' ? 'working' : 'getting');
    after('long', WORKING_LONG_MS, () => set({ long: true }));
    after('lost', WORKING_LOST_MS, lost);
  };

  function lost() {
    if (PAYING.has(state.stage)) to('lost');
  }

  function refusedByBank() {
    if (WATCHED.has(state.stage)) {
      cancel('expiry');
      to('expired');
      return poll(() => EXPIRED_CHECK_MS);
    }
    if (PAYING.has(state.stage)) to('form', { note: 'declined' });
  }

  async function pay(email: string): Promise<void> {
    const made = checkout;
    if (state.stage !== 'form' || !state.boxes || !made) return;
    if (!state.emailSent && !isEmail(email)) return set({ note: 'email' });
    const mine = run;
    const mineStill = () =>
      mine === run && checkout === made && PAYING.has(state.stage);
    sawProcessing = false;
    working();
    if (!state.emailSent) {
      try {
        await made.updateEmail(email.trim());
      } catch {
        // Nothing has started yet, so it is safe to say so.
        if (!mineStill()) return;
        if (deps.online()) to('form', { note: 'email' });
        else to('net');
        return;
      }
      if (!mineStill()) return;
      set({ emailSent: email.trim() });
    }
    let answer: PartnerAnswer;
    try {
      answer = (await made.confirm()) ?? {};
    } catch {
      if (mineStill()) lost();
      return;
    }
    if (!mineStill()) return;
    const details = answer.instructions ?? made.instructions;
    if (details) return show(details);
    const said = answer.error?.message ?? '';
    if (answer.error) {
      if (!sawProcessing && /complete the payment details/i.test(said))
        return to('form', { note: 'card' });
      if (/declin/i.test(said)) return refusedByBank();
      return after('lost', ANSWER_WAIT_MS, lost);
    }
    if ((answer.paymentIntent?.status ?? answer.status) === 'succeeded')
      accepted();
    // Anything else waits for the partner's events: a bank's step, or its result.
  }

  // --- A bank transfer ----------------------------------------------------------------------------

  /** The account to send to, only when it is whole and for exactly our total. */
  function show(details: unknown): void {
    const d = (details ?? {}) as Record<string, unknown>;
    const text = (name: string) =>
      typeof d[name] === 'string' ? (d[name] as string).trim() : '';
    const until = untilOf(d['expiresAt']);
    const transfer = {
      bank: text('bank'),
      accountNumber: text('accountNumber'),
      accountName: text('accountName'),
      until: (until ?? 0) + skew,
    };
    const { view } = state;
    if (
      !view ||
      view.charge ||
      until === null ||
      !transfer.bank ||
      !transfer.accountNumber ||
      !transfer.accountName ||
      d['currency'] !== view.currency ||
      !amountMatches(d['amount'], view.totalMinor)
    )
      return to('hold');
    deps.writeFlag('transfer');
    const left = transfer.until - deps.now();
    if (left <= 0) {
      to('expired');
      return poll(() => EXPIRED_CHECK_MS);
    }
    to('transfer', { transfer, method: 'bank_transfer' });
    after('expiry', left, () => {
      to('expired');
      poll(() => EXPIRED_CHECK_MS);
    });
    poll(() => TRANSFER_CHECK_MS);
  }

  /** Leaves a payment under way: only once the partner has cancelled it. */
  async function change(): Promise<void> {
    const made = checkout;
    const from = state.stage;
    if (!made || state.busy || (from !== 'ask' && from !== 'step')) return;
    const mine = run;
    set({ busy: true });
    let cancelled = false;
    try {
      const said = await within(READY_WAIT_MS, made.cancelPayment());
      cancelled = said === true || (said === undefined && !made.instructions);
    } catch {
      cancelled = false;
    }
    // Paid, expired or lost meanwhile: that wins.
    if (mine !== run || state.stage !== from) return;
    // Still offered as it was: the money may arrive.
    if (!cancelled) {
      if (from === 'ask') return to('transfer', { refused: true });
      return set({ busy: false, refused: true });
    }
    cancel('expiry');
    cancel('poll');
    deps.writeFlag(null);
    const methods = state.view?.methods ?? [];
    const other: PayMethod = from === 'ask' ? 'card' : 'bank_transfer';
    to('form', {
      transfer: null,
      method: methods.includes(other) ? other : state.method,
    });
    if (from === 'step') return select();
    // The account details took the form's place, and the partner's frames went with it.
    try {
      await places(mine, made);
    } catch {
      const now = flowStage();
      if (mine === run && now === 'form') to('net');
    }
  }

  // --- After a lost connection --------------------------------------------------------------------

  async function check(): Promise<void> {
    if (state.stage !== 'lost' || state.busy) return;
    const mine = run;
    set({ busy: true });
    const found = await settled(mine);
    if (found === 'left' || state.stage !== 'lost') return;
    if (found === 'unknown' || !loaded) return set({ busy: false });
    // Not paid as far as we know. The same payment, opened again, says what it is now.
    await begin(mine, loaded);
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** `known`: this tab has the tip's receipt token. */
    start: (known = true) => void start(known),
    stop() {
      run += 1;
      quiet();
    },
    retry: () => void start(),
    choose(method: PayMethod) {
      if (state.stage !== 'form' || state.method === method) return;
      set({ method, note: null });
      void select();
    },
    /** The email is being typed: what was wrong with the last one no longer applies. */
    typed() {
      if (state.stage === 'form' && state.note === 'email') set({ note: null });
    },
    pay,
    sent: () => {
      if (state.stage === 'transfer') to('sent');
    },
    show: () => {
      if (state.stage === 'sent') to('transfer');
    },
    ask: () => {
      if (state.stage === 'transfer') to('ask');
    },
    keep: () => {
      if (state.stage === 'ask' && !state.busy) to('transfer');
    },
    change,
    check,
    /** The person presses to go to the partner's own page. */
    leave,
    offline: lost,
    backOnline: () => void check(),
    /** The tab is looked at again: it may have been paid in another one. */
    visible() {
      if (state.stage === 'form' || WATCHED.has(state.stage)) void settled(run);
    },
  };
}
