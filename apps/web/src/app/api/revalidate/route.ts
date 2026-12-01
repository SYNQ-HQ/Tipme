import { revalidateTag } from 'next/cache';
import { businessTag } from '@/lib/business/business-tag';
import { givingTag } from '@/lib/giving/giving-tag';
import { profileTag } from '@/lib/profiles-api';
import {
  revalidateAuthorised,
  revalidateTarget,
} from '@/lib/revalidate-target';

/**
 * The API calls this when a recipient changes their page, so the cached public page refreshes
 * at once (`expire: 0`: the next visitor never sees the old version). `{ business }` (a slug)
 * refreshes every `/b/<business>/...` page instead (PR B4), and `{ giving }` (an organisation's
 * slug) every `/give/<org>/...` page (TipMe Giving, Task 9).
 */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    secret?: unknown;
  } | null;
  if (
    !revalidateAuthorised(body?.secret, process.env.WEB_REVALIDATE_SECRET ?? '')
  )
    return Response.json({ revalidated: false }, { status: 401 });
  const target = revalidateTarget(body);
  if (!target) return Response.json({ revalidated: false }, { status: 400 });
  const tag =
    'business' in target
      ? businessTag(target.business)
      : 'giving' in target
        ? givingTag(target.giving)
        : profileTag(target.handle);
  revalidateTag(tag, { expire: 0 });
  return Response.json({ revalidated: true });
}
