import { PaymentModeSlot } from '@/components/payment-mode-slot';

/** The small payment-mode note under the claim form (test mode or closed). Nothing when live. */
export function RecipientNote() {
  return (
    <PaymentModeSlot>
      {(_mode, copy) =>
        copy.homeRecipientNotice ? (
          <p className="small recipientnote">{copy.homeRecipientNotice}</p>
        ) : null
      }
    </PaymentModeSlot>
  );
}
