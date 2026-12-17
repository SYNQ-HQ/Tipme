import { PageUnavailable } from '@/components/page-unavailable';
import { PaymentModeSlot } from '@/components/payment-mode-slot';
import { UnavailablePoster } from '@/components/public-poster/lost-poster';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';

/**
 * A person's page that isn't available. The poster screen (the public pages board's E1.3) while the
 * dashboard_poster switch is on, or for a person on the preview list who chose it; today's screen
 * otherwise, and on a failed read (getGivePosterOn, as /give). The profile page renders it for each
 * visit (instant = false), so the read is made at request time.
 */
export default async function ProfileUnavailable() {
  if (await getGivePosterOn())
    return (
      <PaymentModeSlot fallback={<UnavailablePoster showDemo={false} />}>
        {(_mode, copy) => <UnavailablePoster showDemo={copy.previewPages} />}
      </PaymentModeSlot>
    );
  return (
    <PaymentModeSlot fallback={<PageUnavailable showDemo={false} />}>
      {(_mode, copy) => <PageUnavailable showDemo={copy.previewPages} />}
    </PaymentModeSlot>
  );
}
