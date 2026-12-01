import { Container } from '@tipme/ui';
import { CareersList } from '@/components/careers/careers-list';
import { CAREER_ROLES } from '@/lib/careers/roles';
import { openSlugsNow } from '@/lib/careers/open-now';
import { marketingMetadata } from '@/lib/metadata';

export const metadata = marketingMetadata(
  'Careers',
  'Open roles at TipMe. Read about the role and apply by email.',
  '/careers',
);

export default async function Careers() {
  const open = await openSlugsNow();
  const roles = CAREER_ROLES.filter((role) => open.includes(role.slug));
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
        <CareersList roles={roles} />
      </Container>
    </main>
  );
}
