'use client';
import { useParams } from 'next/navigation';
import { MoneyScreen } from '@/components/ops/money-screen';

/** One person's money (board batch 54): whether they can withdraw, and where it all went. */
export default function OpsPersonMoneyPage() {
  const { userId } = useParams<{ userId: string }>();
  return <MoneyScreen key={userId} kind="person" id={userId} />;
}
