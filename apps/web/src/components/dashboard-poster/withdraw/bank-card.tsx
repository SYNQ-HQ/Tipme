import Link from 'next/link';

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
 * a 46px icon tile, where the money goes, and Change. Not shown: the name on the account (plan flag
 * F1: neither the quote nor the collect bank carries it).
 */
export function BankCard({
  line,
  href = '/dashboard/settings#get-paid',
}: {
  line: string;
  href?: string;
}) {
  return (
    <div className="dpw-bank">
      <span className="dpw-bank-ic">
        <BankIcon />
      </span>
      <b className="dpw-bank-line">{line}</b>
      <Link className="dpw-link" href={href}>
        Change
      </Link>
    </div>
  );
}
