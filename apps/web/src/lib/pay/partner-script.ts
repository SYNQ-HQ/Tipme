import type { PartnerCheckout, PartnerScript } from './pay-flow.ts';

// Loads the payment partner's browser script. The script draws every card box, and the bank's step,
// in frames on its own address, so nothing here (or anywhere in TipMe) can read what is typed there.

export interface PartnerElement {
  mount(target: HTMLElement | string): Promise<unknown> | void;
  destroy(): void;
}
/** The four separate parts, never the combined box: that one may move the whole tab (spec, "Safety"). */
export type PartnerPart =
  'verification' | 'cardNumber' | 'cardExpiry' | 'cardCvc';
export interface PageCheckout extends PartnerCheckout {
  create(part: PartnerPart): PartnerElement;
}
interface PartnerGlobal {
  initCheckout(options: {
    clientSecret: string;
    appearance: { variables: { colorPrimary: string } };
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

/** `src` may be a path on the API (the pretend partner's). `color` is read once the page has its look. */
export async function loadPartnerScript(
  src: string,
  apiOrigin: string,
  color: () => Promise<string>,
): Promise<PartnerScript<PageCheckout>> {
  await load(new URL(src, apiOrigin).toString());
  const make = (window as unknown as { Bachs?: () => PartnerGlobal }).Bachs;
  if (typeof make !== 'function')
    throw new Error('The payment script did not start');
  return {
    initCheckout: async (clientSecret) =>
      make().initCheckout({
        clientSecret,
        appearance: { variables: { colorPrimary: await color() } },
      }),
  };
}
