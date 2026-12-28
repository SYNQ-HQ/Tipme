/** Redis layout for the mock provider's pretend ledger (namespaced; disposable). */
export const paymentKey = (prefix: string, reference: string) =>
  `mockprovider:${prefix}:payment:${reference}`;
export const payoutKey = (prefix: string, reference: string) =>
  `mockprovider:${prefix}:payout:${reference}`;
/** Which payout a payout id started, as a provider finds it by its reference. */
export const payoutIdKey = (prefix: string, payoutId: string) =>
  `mockprovider:${prefix}:payout-id:${payoutId}`;
/** Which payment an attempt started (TipMe's attempt id is the merchant reference). */
export const attemptKey = (prefix: string, attemptId: string) =>
  `mockprovider:${prefix}:attempt:${attemptId}`;
/** A You collect scenario's one answer, by the key it was set for (markCollectAnswer). */
export const collectAnswerKey = (prefix: string, key: string) =>
  `mockprovider:${prefix}:collect-answer:${key}`;
/** One You collect transfer, by its idempotency key (= its transfer_group). */
export const collectTransferKey = (prefix: string, key: string) =>
  `mockprovider:${prefix}:collect-transfer:${key}`;
/** The keys of every You collect transfer to one account, oldest first. */
export const accountTransfersKey = (prefix: string, accountRef: string) =>
  `mockprovider:${prefix}:account-transfers:${accountRef}`;
/** A pretend destination's review status (usable unless set). */
export const destinationKey = (prefix: string, destinationRef: string) =>
  `mockprovider:${prefix}:destination:${destinationRef}`;
/** TipMe's pretend balances, as set by markPlatformBalances. */
export const platformBalancesKey = (prefix: string) =>
  `mockprovider:${prefix}:platform-balances`;
/** You collect (plan Task 5): one pretend dispute on TipMe's own account. */
export const disputeKey = (prefix: string, disputeId: string) =>
  `mockprovider:${prefix}:dispute:${disputeId}`;
/** Every pretend dispute, scored by when it was raised (ms). */
export const disputesKey = (prefix: string) =>
  `mockprovider:${prefix}:disputes`;
/** Which dispute an evidence key submitted. */
export const disputeEvidenceKey = (prefix: string, key: string) =>
  `mockprovider:${prefix}:dispute-evidence:${key}`;
/** The name the pretend partner resolves for an account number, as set by markResolvedName. */
export const resolvedNameKey = (prefix: string, accountNumber: string) =>
  `mockprovider:${prefix}:resolved-name:${accountNumber}`;
/** The name and number a pretend destination was added with, read back by payoutDestinationDetails. */
export const destinationDetailsKey = (prefix: string, destinationRef: string) =>
  `mockprovider:${prefix}:destination-details:${destinationRef}`;
/** Own checkout: which payment a pretend secret pays. */
export const browserSecretKey = (prefix: string, secret: string) =>
  `mockprovider:${prefix}:browser-secret:${secret}`;
/** Own checkout: what the pretend browser script saved for a payment (the email, a transfer). */
export const browserPaymentKey = (prefix: string, reference: string) =>
  `mockprovider:${prefix}:browser-payment:${reference}`;
/** Tips from abroad: how the pretend partner answers when asked for its dollar rate. */
export const exchangeRateKey = (prefix: string) =>
  `mockprovider:${prefix}:exchange-rate`;
