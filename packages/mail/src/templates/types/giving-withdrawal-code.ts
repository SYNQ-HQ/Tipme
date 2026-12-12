import { codeMail } from './sign-in-code.js';

/** The code an owner or an allowed HQ admin types to confirm an organisation's withdrawal. */
export const givingWithdrawalCode = codeMail({
  id: 'giving_withdrawal_code',
  subject: 'Confirm your organisation’s withdrawal',
  heading: 'Confirm the withdrawal',
  intro:
    'Enter this code to confirm a withdrawal from your organisation’s TipMe balance.',
  reason:
    'You get this email because someone asked to withdraw money for an organisation you manage on TipMe. If it wasn’t you, don’t share this code, and contact support@usetipme.xyz straight away.',
});
