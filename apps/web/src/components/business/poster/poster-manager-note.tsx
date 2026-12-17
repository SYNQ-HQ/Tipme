'use client';
import Link from 'next/link';
import {
  managerNoteWording,
  useManagedBusiness,
} from '../use-managed-business';
import { EyeIcon } from './business-poster-frame';

/**
 * The managers' note on the poster business page (board B1 note()): the paper note, today's
 * wording and roles read (useManagedBusiness). Added in the browser after the read, so the cached
 * public HTML is the same for every visitor.
 */
export function PosterManagerNote({
  business,
  shown,
}: {
  business: string;
  shown: 'places' | 'unavailable';
}) {
  const managed = useManagedBusiness(business);
  if (!managed) return null;
  return (
    <div className="bzp-note" role="note">
      <EyeIcon />
      <p>
        {managerNoteWording(managed, shown)}{' '}
        <Link href="/dashboard/business">Go to your business dashboard</Link>
      </p>
    </div>
  );
}
