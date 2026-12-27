import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Container } from '@tipme/ui';
import { RoleDetail } from '@/components/careers/role-detail';
import { isOpen, roleBySlug } from '@/lib/careers/careers';
import '../../../careers/careers.css';

export const metadata: Metadata = {
  title: 'Role on a given day',
  robots: { index: false, follow: false },
};

// Request-time state: the day comes from the address.
export const instant = false;

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ today?: string; closesOn?: string }>;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Test copies only: a role page as it reads on `today` with the closing date `closesOn`
 * (/dev/careers-closed/<role>?closesOn=2026-12-20&today=2026-12-21), so the browser suite can see a
 * closed role from its real Markdown file in a production build. The server's clock can't be moved
 * there. Same gate as /dev/inbox: a 404 in a production build unless NEXT_PUBLIC_PRETEND_DELIVERY=on
 * (production never sets it).
 */
export default async function CareersOnADayPage({
  params,
  searchParams,
}: Props) {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PUBLIC_PRETEND_DELIVERY !== 'on'
  )
    notFound();
  await connection();
  const role = roleBySlug((await params).slug);
  const { today, closesOn } = await searchParams;
  if (!role || !today || !DAY.test(today) || (closesOn && !DAY.test(closesOn)))
    notFound();
  // On a chosen day the role is not filled yet: only the dates decide.
  const onDay = {
    ...role,
    filled: undefined,
    ...(closesOn ? { closesOn } : {}),
  };
  // Midday in Lagos on that day.
  const open = isOpen(onDay, new Date(`${today}T12:00:00+01:00`));
  return (
    <main id="main" tabIndex={-1} className="careers-page marketing-page">
      <Container>
        <RoleDetail role={onDay} open={open} />
      </Container>
    </main>
  );
}
