'use client';
import Link from 'next/link';
import {
  managerNoteWording as wording,
  useManagedBusiness,
} from './use-managed-business';

/**
 * The business page's quiet note for its own managers (BusinessProfile board, section 3). Added in
 * the browser after the roles read, so the cached public HTML is the same for every visitor.
 */
export function BusinessManagerNote({
  business,
  shown,
}: {
  business: string;
  /** What visitors get at this address: the places list, or the "isn't taking tips" screen. */
  shown: 'places' | 'unavailable';
}) {
  const managed = useManagedBusiness(business);
  if (!managed) return null;
  return (
    <div className="business-manager-note" role="note">
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        <circle
          cx="12"
          cy="12"
          r="3"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
      </svg>
      <p>
        {wording(managed, shown)}{' '}
        <Link href="/dashboard/business">Go to your business dashboard</Link>
      </p>
    </div>
  );
}
