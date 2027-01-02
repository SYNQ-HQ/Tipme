'use client';
import Link from 'next/link';
import { formatCount, showingWords, type PerPage } from '@/lib/ops-people-view';

/** The numbered pages under an Ops list (People's, shared with Transactions): links, so a page can be
 * opened apart or sent to someone. */
export function OpsPager({
  page,
  perPage,
  total,
  hrefFor,
  onPerPage,
}: {
  page: number;
  perPage: PerPage;
  total: number;
  hrefFor: (page: number) => string;
  onPerPage: (perPage: PerPage) => void;
}) {
  const last = Math.max(1, Math.ceil(total / perPage));
  const step = (to: number, words: string, rel: 'prev' | 'next') =>
    to < 1 || to > last ? (
      <span className="dp-pill ops-pill-chip" aria-disabled="true">
        {words}
      </span>
    ) : (
      <Link
        className="dp-pill ops-pill-chip"
        href={hrefFor(to)}
        rel={rel}
        scroll={false}
      >
        {words}
      </Link>
    );
  return (
    <nav className="ops-pager" aria-label="Pages">
      <p>{showingWords(page, perPage, total)}</p>
      <select
        className="ops-inp"
        aria-label="Per page"
        value={perPage}
        onChange={(event) => onPerPage(Number(event.target.value) as PerPage)}
      >
        {[25, 50, 100].map((n) => (
          <option key={n} value={n}>
            {n} a page
          </option>
        ))}
      </select>
      {step(page - 1, '‹ Previous', 'prev')}
      <span>
        Page {formatCount(page)} of {formatCount(last)}
      </span>
      {step(page + 1, 'Next ›', 'next')}
    </nav>
  );
}
