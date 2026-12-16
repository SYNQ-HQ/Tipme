// Copy the docs site must never carry (spec "Anti-goals"; owner rule, 1 Nov 2026): the payment
// partner's name or any other provider's, a "powered by" badge, or any hint that a regulator, the
// partner or legal approved TipMe.
export const FORBIDDEN = [
  ['a payment provider', /bachs|paystack|flutterwave|monnify|stripe/i],
  ['a "powered by" badge', /powered\s+by/i],
  [
    'a regulatory claim',
    /\blicen[cs]ed\b|\bregulated\b|approved by|authori[sz]ed by|\bCBN\b|central bank/i,
  ],
];

/** The forbidden things `text` contains, by label. */
export function forbiddenIn(text) {
  return FORBIDDEN.filter(([, pattern]) => pattern.test(text)).map(
    ([label]) => label,
  );
}
