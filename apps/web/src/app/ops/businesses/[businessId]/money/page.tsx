'use client';
import { useParams } from 'next/navigation';
import { MoneyScreen } from '@/components/ops/money-screen';

/** One business's money (board batch 54): whether it can withdraw, and where it all went. */
export default function OpsBusinessMoneyPage() {
  const { businessId } = useParams<{ businessId: string }>();
  return <MoneyScreen key={businessId} kind="business" id={businessId} />;
}
