import { Container } from '@tipme/ui';
import { CareersList } from '@/components/careers/careers-list';
import { careerRoles } from '@/lib/careers/roles';
import { openSlugsNow } from '@/lib/careers/open-now';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { marketingMetadata } from '@/lib/metadata';

export const metadata = marketingMetadata(
  'Careers',
  'Open roles at TipMe. Read about the role and apply by email.',
  '/careers',
);

// The page waits for the public_redesign switch (kept 15 seconds per web instance), so it is rendered
// for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

/** The open roles; in the home page's look while the public_redesign switch is on (27 Dec 2026). */
export default async function Careers() {
  const open = await openSlugsNow();
  const roles = careerRoles().filter((role) => open.includes(role.slug));
  const filled = careerRoles().filter((role) => role.filled);
  if (await getPublicRedesignOn()) {
    const [{ SiteFrame }, { SiteCareers }] = await Promise.all([
      import('@/components/site/site-frame'),
      import('@/components/site/site-careers'),
    ]);
    return (
      <SiteFrame>
        <SiteCareers roles={roles} filled={filled} />
      </SiteFrame>
    );
  }
  return (
    <main id="main" tabIndex={-1} className="careers-page marketing-page">
      <Container>
        <header className="careers-head">
          <p className="eyebrow">Careers</p>
          <h1>Work with us at TipMe</h1>
          <p className="careers-lede">
            We are building the future of how people say thank you, support what
            they believe in and get recognised for it.
          </p>
        </header>
        <CareersList roles={roles} filled={filled} />
      </Container>
    </main>
  );
}
