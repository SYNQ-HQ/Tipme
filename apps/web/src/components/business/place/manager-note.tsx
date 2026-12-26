'use client';
import Link from 'next/link';
import {
  managerNoteWording,
  useManagedBusiness,
} from '../use-managed-business';

/** Only a manager of this business sees it, added in the browser after the roles read. */
export function PlaceManagerNote({
  business,
  shown,
}: {
  business: string;
  shown: 'places' | 'unavailable';
}) {
  const managed = useManagedBusiness(business);
  if (!managed) return null;
  return (
    <div className="plc-note" role="note">
      {managerNoteWording(managed, shown)}{' '}
      <Link href="/dashboard/business">Go to your business dashboard</Link>
    </div>
  );
}
