import { notFound } from 'next/navigation';
import { Container } from '@tipme/ui';
import { RoleDetail } from '@/components/careers/role-detail';
import {
  jobPostingJsonLd,
  roleBySlug,
  roleDescription,
} from '@/lib/careers/careers';
import { openSlugsNow } from '@/lib/careers/open-now';
import { careerRoles } from '@/lib/careers/roles';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { marketingMetadata, siteOrigin } from '@/lib/metadata';
import { serializeJsonLd } from '@/lib/structured-data';

type Props = { params: Promise<{ slug: string }> };

// The page waits for the public_redesign switch (kept 15 seconds per web instance), so it is rendered
// for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

export function generateStaticParams() {
  return careerRoles().map((role) => ({ slug: role.slug }));
}

export async function generateMetadata({ params }: Props) {
  const role = roleBySlug((await params).slug);
  if (!role) return {};
  return marketingMetadata(
    `${role.title} — Careers`,
    roleDescription(role, (await openSlugsNow()).includes(role.slug)),
    `/careers/${role.slug}`,
  );
}

export default async function CareerRolePage({ params }: Props) {
  const role = roleBySlug((await params).slug);
  if (!role) notFound();
  const open = (await openSlugsNow()).includes(role.slug);
  // Only an open role is advertised to job search; a closed one drops its posting.
  const posting = open ? (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: serializeJsonLd(jobPostingJsonLd(role, siteOrigin.origin)),
      }}
    />
  ) : null;
  if (await getPublicRedesignOn()) {
    const [{ SiteFrame }, { SiteRole }] = await Promise.all([
      import('@/components/site/site-frame'),
      import('@/components/site/site-role'),
    ]);
    return (
      <SiteFrame>
        {posting}
        <SiteRole role={role} open={open} />
      </SiteFrame>
    );
  }
  return (
    <main id="main" tabIndex={-1} className="careers-page marketing-page">
      {posting}
      <Container>
        <RoleDetail role={role} open={open} />
      </Container>
    </main>
  );
}
