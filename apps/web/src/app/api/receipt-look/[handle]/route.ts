import { NextResponse } from 'next/server';
import { API_ORIGIN as BROWSER_API_ORIGIN } from '@/lib/avatar-source';
import { getPublicProfile } from '@/lib/profiles-api';
import { receiptLook } from '@/lib/receipt-look';

/**
 * The look of a tip receipt to this page (the public board's R1, owner 16 Dec 2026): the creator's
 * Page Studio style, read as their page reads it (getPublicProfile, cached until the page changes,
 * then studioFor), or `null` for Classic. Public, as the page is: it says only how the page looks.
 * Any failure is Classic, so the receipt never waits on it.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ handle: string }> },
): Promise<Response> {
  const { handle } = await params;
  let data = null;
  try {
    data = receiptLook(await getPublicProfile(handle), BROWSER_API_ORIGIN);
  } catch {
    data = null;
  }
  return NextResponse.json(
    { data },
    { headers: { 'Cache-Control': 'public, max-age=30' } },
  );
}
