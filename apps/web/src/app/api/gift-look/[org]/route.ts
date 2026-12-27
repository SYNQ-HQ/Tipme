import { NextResponse } from 'next/server';
import { loadPublicGivingPage } from '@/lib/giving/public-api';
import { giftLook } from '@/lib/pub-look';

/**
 * The look of a redesigned receipt for a gift to this organisation (approved 27 Dec 2026): the style
 * of its giving page, read as that page reads it (cached until the page changes), or `null` for lilac.
 * Public, as the page is: it says only how the page looks. Any failure is lilac, so a receipt never
 * waits on it. The receipt's own answer stays free of it (as /api/receipt-look is for tips).
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ org: string }> },
): Promise<Response> {
  const { org } = await params;
  const page = await loadPublicGivingPage(org, []);
  const data =
    page && typeof page === 'object' ? giftLook(page.organisation) : null;
  return NextResponse.json(
    { data },
    { headers: { 'Cache-Control': 'public, max-age=30' } },
  );
}
