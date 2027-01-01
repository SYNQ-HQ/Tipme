import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ReportLink } from '@/components/pub/report-link';
import { PubFrame } from '@/components/pub/pub-frame';
import { PubSkeleton } from '@/components/pub/pub-parts';
import { JoinCard } from '@/components/pub/join-card';
import { PILOT_NOTICE_SUPPORT_EMAIL } from '@/lib/pilot';

/** The same for every link, real or not: the business's name is never in a preview. */
export const metadata: Metadata = {
  title: 'Monthly reports',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// Whose it is, and what it opens, are this visitor's own.
export const instant = false;

async function Body({ params }: { params: Promise<{ link: string }> }) {
  const { link } = await params;
  return <ReportLink key={link} link={link} />;
}

/** A business's monthly reports, for its accountant (ADR-0028), who has no TipMe account. */
export default function ReportPage({
  params,
}: {
  params: Promise<{ link: string }>;
}) {
  return (
    <PubFrame
      tone="join"
      label="report"
      foot={<a href={`mailto:${PILOT_NOTICE_SUPPORT_EMAIL}`}>Help</a>}
    >
      <Suspense
        fallback={
          <JoinCard>
            <PubSkeleton label="Loading the reports" />
          </JoinCard>
        }
      >
        <Body params={params} />
      </Suspense>
    </PubFrame>
  );
}
