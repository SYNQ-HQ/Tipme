'use client';
import { usePathname } from 'next/navigation';
import { useAddressSheet } from './use-address-sheet';

/** The tip a /dashboard/tips/<id> path names, or null on the list. */
const tipIdOf = (path: string) =>
  /^\/dashboard\/tips\/([^/]+)\/?$/.exec(path)?.[1] ?? null;
const addressOf = (id: string | null) =>
  id ? `/dashboard/tips/${id}` : '/dashboard/tips';

const named = () => tipIdOf(location.pathname);

/** Which tip's sheet is open: the address says it. */
export function useOpenTip(linked?: string) {
  const path = usePathname();
  const tipId = path ? tipIdOf(path) : (linked ?? null);
  return { tipId, ...useAddressSheet(tipId, addressOf, named) };
}
