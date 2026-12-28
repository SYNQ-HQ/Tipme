import { connection } from 'next/server';
import { androidLinks, appLinksAnswer } from '@/lib/app-links';

/** Which links open the phone app (lib/app-links.ts), from the running server's settings. */
export async function GET(): Promise<Response> {
  await connection();
  return appLinksAnswer(androidLinks(process.env));
}
