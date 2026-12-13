import Link from 'next/link';
import { holderName } from '@/lib/bank-holder-name';

/** The reference's bank icon (`P.bank`): a pillared building. */
export function BankIcon() {
  return (
    <svg
      className="dp-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 10l9-6 9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18" />
    </svg>
  );
}

/**
 * The black bank card under the amount (COMPONENTS §11; reference `.bankcard`, `.wmain .bankcard`):
 * a 46px icon tile, where the money goes, and Change. Under the bank, the account holder's name as
 * the bank gave it (reference line 1545, `.mute`), only when one is stored: with none, the row is
 * exactly as it was.
 */
export function BankCard({
  line,
  name,
  href = '/dashboard/settings#get-paid',
}: {
  line: string;
  name?: string | null;
  href?: string;
}) {
  const holder = holderName(name);
  return (
    <div className="dpw-bank">
      <span className="dpw-bank-ic">
        <BankIcon />
      </span>
      {holder ? (
        <span className="dpw-bank-txt">
          <b className="dpw-bank-line">{line}</b>
          <span className="dpw-bank-name">{holder}</span>
        </span>
      ) : (
        <b className="dpw-bank-line">{line}</b>
      )}
      <Link className="dpw-link" href={href}>
        Change
      </Link>
    </div>
  );
}
