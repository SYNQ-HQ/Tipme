'use client';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { useParams } from 'next/navigation';
import {
  checkoutApiUrl,
  openTipPayment,
  tipPayment,
  tipStatus,
} from '@/lib/api-client';
import { readBoxLook } from '@/lib/pay/box-look';
import { dropHandedEmail, handedEmail } from '@/lib/pay/own-email';
import {
  loadPartnerScript,
  type PageCheckout,
  type PartnerElement,
  type PartnerPart,
} from '@/lib/pay/partner-script';
import type { TipPaymentView } from '@tipme/contracts';
import {
  createPayFlow,
  type PayFlag,
  type PayFlow,
  type PayFlowDeps,
  type PayState,
  type PayView,
} from '@/lib/pay/pay-flow';
import { currentToken, keepToken, withToken } from '@/lib/receipt-token';

// What TipMe's own payment page does, whatever it looks like: the rules (lib/pay/pay-flow.ts) wired to
// the browser. The email is held here until the partner's script takes it: it is sent nowhere else, and
// the payment's secret never reaches this file's state.

const LOADING: PayState<never> = {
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
const never = () => () => undefined;
const flagKey = (tipId: string) => `tipme.pay.${tipId}`;

/** What is being paid here: a tip, or a gift (lib/giving/gift-pay.ts). By its id and receipt token. */
export interface PaySource<V extends PayView> {
  token(id: string): string | null;
  keep(id: string, token: string): void;
  read(
    id: string,
    token: string,
  ): ReturnType<PayFlowDeps<PageCheckout, V>['readPayment']>;
  open(
    id: string,
    token: string,
    ui: 'embedded' | 'hosted',
  ): ReturnType<PayFlowDeps<PageCheckout, V>['openPayment']>;
  status(
    id: string,
    token: string,
  ): ReturnType<PayFlowDeps<PageCheckout, V>['readStatus']>;
  /** The token goes with it only where this browser can't keep it. */
  carry(url: string, id: string, token: string): string;
  receiptPath(id: string): string;
}
const tipSource: PaySource<TipPaymentView> = {
  token: currentToken,
  keep: keepToken,
  read: tipPayment,
  open: openTipPayment,
  status: tipStatus,
  carry: withToken,
  receiptPath: (tipId) => `/tip/${tipId}`,
};

/** Resolves once `read` gives something: the page draws the partner's places when its look is in. */
async function appear<T>(read: () => T | null | undefined): Promise<T> {
  for (;;) {
    const found = read();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

function usePayFlow<V extends PayView>(
  tipId: string,
  root: RefObject<HTMLDivElement | null>,
  waits: boolean,
  source: PaySource<V>,
) {
  const [flow, setFlow] = useState<PayFlow<V> | null>(null);
  const state = useSyncExternalStore(
    flow?.subscribe ?? never,
    (): PayState<V> => flow?.get() ?? LOADING,
    (): PayState<V> => LOADING,
  );
  useEffect(() => {
    const token = source.token(tipId);
    if (token) source.keep(tipId, token);
    const own = token ?? '';
    let boxes: PartnerElement[] = [];
    let bank: PartnerElement | null = null;
    const mount = async (
      checkout: PageCheckout,
      part: PartnerPart | 'card',
    ) => {
      const target = await appear(() =>
        root.current?.querySelector<HTMLElement>(`[data-place="${part}"]`),
      );
      target.replaceChildren();
      const element =
        part === 'card'
          ? checkout.create(part, { fields: 'never' })
          : checkout.create(part);
      await element.mount(target);
      return element;
    };
    const made = createPayFlow<PageCheckout, V>({
      tipId,
      receiptPath: source.receiptPath(tipId),
      waits,
      readPayment: () => source.read(tipId, own),
      openPayment: (ui) => source.open(tipId, own, ui),
      readStatus: () => source.status(tipId, own),
      loadScript: (url) =>
        loadPartnerScript(
          url,
          checkoutApiUrl('') || location.origin,
          async () => readBoxLook(await appear(() => root.current)),
        ),
      mountBank: async (checkout) => {
        bank?.destroy();
        bank = await mount(checkout, 'verification');
      },
      mountBoxes: async (checkout, one) => {
        boxes = await Promise.all(
          one
            ? [mount(checkout, 'card')]
            : [
                mount(checkout, 'cardNumber'),
                mount(checkout, 'cardExpiry'),
                mount(checkout, 'cardCvc'),
              ],
        );
      },
      clearBoxes: () => {
        for (const box of boxes.splice(0)) box.destroy();
      },
      go: (url) => location.assign(source.carry(url, tipId, own)),
      replace: (url) => location.replace(url),
      online: () => navigator.onLine,
      readFlag: () => {
        try {
          const flag = sessionStorage.getItem(flagKey(tipId));
          return flag === 'transfer' || flag === 'accepted' ? flag : null;
        } catch {
          return null;
        }
      },
      writeFlag: (flag: PayFlag | null) => {
        try {
          if (flag) sessionStorage.setItem(flagKey(tipId), flag);
          else sessionStorage.removeItem(flagKey(tipId));
        } catch {
          // Without it a reload asks our API and the partner, which know more anyway.
        }
      },
      now: () => Date.now(),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (timer) => window.clearTimeout(timer as number),
    });
    // The flow lives as long as the page: made here because it reads this tab's token.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFlow(made);
    made.start(token !== null);
    const seen = () => {
      if (document.visibilityState === 'visible') made.visible();
    };
    // Restored whole by Back: what it shows may be long over.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) made.start(token !== null);
    };
    document.addEventListener('visibilitychange', seen);
    addEventListener('offline', made.offline);
    addEventListener('online', made.backOnline);
    addEventListener('pageshow', restored);
    return () => {
      made.stop();
      document.removeEventListener('visibilitychange', seen);
      removeEventListener('offline', made.offline);
      removeEventListener('online', made.backOnline);
      removeEventListener('pageshow', restored);
    };
  }, [tipId, root, waits, source]);
  return { flow, state };
}

/**
 * The payment of this address: its state, and `root`, where the partner's places are drawn. `waits`:
 * the page has something to say before it leaves for the partner's own page (`flow.leave`).
 */
export function usePayPage({ waits = false }: { waits?: boolean } = {}) {
  const { tipId } = useParams<{ tipId: string }>();
  return { tipId, ...usePayment(tipId, tipSource, waits) };
}

/** The same for a gift's address (`source`: lib/giving/gift-pay.ts). */
export function useGiftPayPage<V extends PayView>(source: PaySource<V>) {
  const { giftId } = useParams<{ giftId: string }>();
  return { giftId, ...usePayment(giftId, source, false) };
}

function usePayment<V extends PayView>(
  id: string,
  source: PaySource<V>,
  waits: boolean,
) {
  const root = useRef<HTMLDivElement>(null);
  const { flow, state } = usePayFlow(id, root, waits, source);
  const { stage } = state;

  // A new step says its own heading; within one card the first screen is left alone.
  const before = useRef(stage);
  useEffect(() => {
    const from = before.current;
    before.current = stage;
    if (from === stage || from === 'loading' || stage === 'loading') return;
    // Paying keeps the button in place, and a refusal is read out beside it.
    if (stage === 'working' || stage === 'getting') return;
    if (stage === 'form' && (from === 'working' || from === 'getting')) return;
    const headings =
      root.current?.querySelectorAll<HTMLElement>('[data-pay-heading]');
    headings?.[headings.length - 1]?.focus({ preventScroll: false });
  }, [stage]);

  return { root, flow, state };
}

/**
 * The email the partner needs: typed here, or their own account's when they came signed in, or the one
 * a giver gave for their receipt.
 */
export function usePayEmail({
  note,
  emailSent,
}: Pick<PayState, 'note' | 'emailSent'>) {
  const [typed, setTyped] = useState<string | null>(null);
  const params = useParams<{ tipId?: string; giftId?: string }>();
  const tipId = params.tipId ?? params.giftId ?? '';
  // Left in this tab by the page before (lib/pay/own-email.ts).
  const [own] = useState(() => handedEmail(tipId));
  const email = typed ?? own ?? '';
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (note === 'email') field.current?.focus();
  }, [note]);
  useEffect(() => {
    if (emailSent) dropHandedEmail(tipId);
  }, [emailSent, tipId]);

  return { own, email, field, setTyped };
}
