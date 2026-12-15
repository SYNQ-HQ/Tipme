'use client';
import { useParams } from 'next/navigation';
import { BusinessDetail } from '@/components/ops/business-detail';

/**
 * One business for staff (PR B2): masked facts, a reveal with a reason, its locations and managers,
 * who pays its withdrawal fee, and the three changes (components/ops/business-detail.tsx, shared
 * with the poster list's sheet).
 */
export default function OpsBusinessPage() {
  const { businessId } = useParams<{ businessId: string }>();
  return <BusinessDetail businessId={businessId} />;
}
