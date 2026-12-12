import Link from 'next/link';

/**
 * The black bank card under the amount (COMPONENTS §11; reference `.bankcard`). Task 1 stub: the
 * bank line and Change only. Not shown: the account holder's name (plan flag F1, no such field).
 */
export function BankCard({ line, href }: { line: string; href: string }) {
  return (
    <div className="dpw-bankcard">
      <b>{line}</b>
      <Link href={href}>Change</Link>
    </div>
  );
}
