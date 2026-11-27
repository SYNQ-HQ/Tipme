import Link from 'next/link';
import { GIVING_FOCUS_KEY } from '@/lib/giving/give-flow';
import type { PublicGivingPage } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';

/**
 * The branch picker (spec §6.1): each branch is a link to its own address, so its branch-only
 * categories come with it and the browser's Back returns here. "Not sure?" gives to the
 * organisation itself, attributed to HQ, without leaving the page. A QR visit keeps `?src=qr`.
 */
export function BranchPicker({
  organisation,
  branches,
  qr,
  onNotSure,
}: {
  organisation: { slug: string; name: string };
  branches: NonNullable<PublicGivingPage['branches']>;
  qr: boolean;
  onNotSure(): void;
}) {
  return (
    <>
      <nav aria-label={GIVING_COPY.page.branchesLabel}>
        {/* `role` kept: Safari drops a styled list's semantics. */}
        <ul className="give-branches" role="list">
          {branches.map((branch) => (
            <li key={branch.slug}>
              <Link
                // The branch's page moves focus to its first question (give-form.tsx).
                onClick={() => {
                  try {
                    sessionStorage.setItem(GIVING_FOCUS_KEY, '1');
                  } catch {
                    // No storage: focus starts at the top of the page, as on any arrival.
                  }
                }}
                className="give-branch"
                href={`/give/${organisation.slug}/${branch.slug}${qr ? '?src=qr' : ''}`}
              >
                <span className="give-branch__words">
                  <span className="give-branch__name">{branch.name}</span>
                  <span className="give-branch__city">{branch.city}</span>
                </span>
                <svg
                  className="give-branch__chevron"
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M9 6l6 6-6 6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <button type="button" className="give-not-sure" onClick={onNotSure}>
        {GIVING_COPY.notSure(organisation.name)}
      </button>
    </>
  );
}
