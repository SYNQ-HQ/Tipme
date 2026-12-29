import { Container } from '@tipme/ui';
import { getReleaseFlags } from '@/lib/business/available-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { marketingMetadata } from '@/lib/metadata';
import { BusinessInterestForm } from './business-interest-form';
import { CreateBusiness } from './create-business';

export const metadata = marketingMetadata(
  'For businesses',
  'TipMe for businesses: customers tip the people who served them, and every tip goes to that person.',
  '/for-businesses',
);

/** While TipMe for businesses is off: interest only, no pricing and no date (PageBusinesses). */
function ComingSoon() {
  return (
    <>
      <div>
        <h1 id="businesses-title" className="creators-title">
          TipMe for businesses is on its way.
        </h1>
        <p className="creators-lede business-hero__lede">
          We’re still building it. Leave your email and we’ll tell you when it’s
          ready.
        </p>
      </div>
      <BusinessInterestForm />
    </>
  );
}

/** On (BUSINESS_ENABLED): an invitation to create a business (owner's answer Q3, 6 Nov 2026). */
function Open({ signup }: { signup: boolean }) {
  return (
    <>
      <div>
        <h1 id="businesses-title" className="creators-title">
          Let your customers tip your team.
        </h1>
        <p className="creators-lede business-hero__lede">
          Customers scan one code at your place, find the person who served
          them, and tip them.
        </p>
      </div>
      <CreateBusiness signup={signup} />
    </>
  );
}

// The page waits for the public_redesign and business switches (each kept 15 seconds per web instance),
// so it is rendered for each visit rather than from a shell that would pick a look, or say "on its
// way", before it knows. What it says is then in the first HTML, for a reader without JavaScript too.
export const instant = false;

/** Businesses, built to the PageBusinesses board. Which version shows is read per request, and so is
 * the look: the public_redesign switch on draws the home page's (owner, 27 Dec 2026). */
export default async function ForBusinesses() {
  const flags = await getReleaseFlags();
  if (await getPublicRedesignOn()) {
    const [{ SiteFrame }, { SiteBusinessesOpen, SiteBusinessesSoon }] =
      await Promise.all([
        import('@/components/site/site-frame'),
        import('@/components/site/site-businesses'),
      ]);
    return (
      <SiteFrame>
        {flags.business ? (
          <SiteBusinessesOpen signup={flags.businessSignup} />
        ) : (
          <SiteBusinessesSoon />
        )}
      </SiteFrame>
    );
  }
  return (
    <main id="main" tabIndex={-1} className="marketing-page">
      <Container>
        <section className="business-hero" aria-labelledby="businesses-title">
          {flags.business ? (
            <Open signup={flags.businessSignup} />
          ) : (
            <ComingSoon />
          )}
        </section>
      </Container>
    </main>
  );
}
