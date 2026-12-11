import {
  bachsAccountReadiness,
  type BachsRecipientAccount,
} from './provider.js';

const BLOCKED_BANK_TRANSFER = new Set(['restricted', 'rejected']);

/**
 * Giving slice 2: whether an organisation's merchant account is ready to take gifts, for either
 * provider. It is `bachsAccountReadiness` ACTIVE with NGN bank transfer active too (bank transfer
 * is always offered on a gift, P2-11). A blocked bank transfer is RESTRICTED; anything else short
 * of that is still onboarding.
 */
export function organisationMerchantReadiness(account: BachsRecipientAccount): {
  status: 'ACTIVE' | 'ONBOARDING' | 'RESTRICTED';
  chargesEnabled: boolean;
} {
  const base = bachsAccountReadiness(account);
  if (base.status === 'RESTRICTED') return base;
  if (BLOCKED_BANK_TRANSFER.has(account.bankTransferStatus ?? ''))
    return { status: 'RESTRICTED', chargesEnabled: false };
  if (base.status === 'ACTIVE' && account.bankTransferStatus === 'active')
    return { status: 'ACTIVE', chargesEnabled: true };
  return { status: 'ONBOARDING', chargesEnabled: false };
}
