/**
 * How a verified read says a payment was made, as the payments package names it. `USD_CARD` is only
 * ever a tip from abroad (ADR-0018); Pro and Giving take naira, and refuse a payment in anything else
 * on its currency.
 */
export type PaidMethodName = 'NGN_CARD' | 'NGN_BANK_TRANSFER' | 'USD_CARD';
