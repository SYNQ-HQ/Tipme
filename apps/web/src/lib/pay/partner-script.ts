import type { PartnerFont, PartnerLook } from './box-look.ts';
import type { PartnerCheckout, PartnerScript } from './pay-flow.ts';

// Loads the payment partner's browser script. The script draws every card box, and the bank's step,
// in frames on its own address, so nothing here (or anywhere in TipMe) can read what is typed there.

export interface PartnerElement {
  mount(target: HTMLElement | string): Promise<unknown> | void;
  destroy(): void;
}
/**
 * In naira the four separate parts, never the combined box: that one may move the whole tab (spec,
 * "Safety"). In dollars the partner has only the combined box (`card`), with its bank step beside it.
 */
export type PartnerPart =
  'verification' | 'cardNumber' | 'cardExpiry' | 'cardCvc';
export interface PageCheckout extends PartnerCheckout {
  create(part: PartnerPart): PartnerElement;
  /** `fields: 'never'`: only the card is asked for in it, no name or address. */
  create(part: 'card', options: { fields: 'never' }): PartnerElement;
}
interface PartnerGlobal {
  initCheckout(options: {
    clientSecret: string;
    appearance: PartnerLook;
    fonts: PartnerFont[];
  }): Promise<PageCheckout>;
}

const started = new Map<string, Promise<void>>();

/** One script tag per address; a failed one is dropped, so Try again can load it. */
function load(src: string): Promise<void> {
  const kept = started.get(src);
  if (kept) return kept;
  const loading = new Promise<void>((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = src;
    tag.async = true;
    tag.onload = () => resolve();
    tag.onerror = () => {
      tag.remove();
      started.delete(src);
      reject(new Error('The payment script did not load'));
    };
    document.head.append(tag);
  });
  started.set(src, loading);
  return loading;
}

/** `src` may be a path on the API (the pretend partner's). `look` is read once the page has its own. */
export async function loadPartnerScript(
  src: string,
  apiOrigin: string,
  look: () => Promise<{ appearance: PartnerLook; fonts: PartnerFont[] }>,
): Promise<PartnerScript<PageCheckout>> {
  await load(new URL(src, apiOrigin).toString());
  const make = (window as unknown as { Bachs?: () => PartnerGlobal }).Bachs;
  if (typeof make !== 'function')
    throw new Error('The payment script did not start');
  return {
    initCheckout: async (clientSecret) => {
      const { appearance, fonts } = await look();
      return make().initCheckout({ clientSecret, appearance, fonts });
    },
  };
}
