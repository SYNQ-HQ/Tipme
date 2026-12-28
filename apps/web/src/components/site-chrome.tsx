import { BusinessesWho } from '@/components/business/businesses-who';
import { Footer } from '@/components/footer';
import { Navigation } from '@/components/navigation';
import {
  GetTippedWords,
  HeaderBusinessStart,
  HeaderInfrastructure,
} from '@/components/release-flags-slot';

/**
 * The shared header and footer. The root layout takes them from its @header and @footer slots:
 * every address but Home gets them (the slots' (site) layouts); Home's slot pages render nothing,
 * so they are not in its HTML at all.
 */
export function SiteHeader() {
  return (
    <Navigation
      businesses={<BusinessesWho />}
      infrastructure={<HeaderInfrastructure />}
      claimWords={<GetTippedWords />}
      businessStart={<HeaderBusinessStart />}
    />
  );
}

export function SiteFooter() {
  return <Footer />;
}
