import { readDocument } from '@/lib/openapi';

// /openapi.json: the document the reference is drawn from, for tools that write an API client in any
// language. Written once at build time, like every other file here.
export const dynamic = 'force-static';

export async function GET() {
  return Response.json(await readDocument());
}
