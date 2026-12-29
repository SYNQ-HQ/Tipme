import { notFound } from 'next/navigation';
import { markdown } from '@/lib/llms';

// Written once at build time into out/md; scripts/place-markdown.mjs then moves each file up beside
// its page (/quick-start.md), which a route can't do itself: [[...slug]] already owns the root.
export const dynamic = 'force-static';
export const dynamicParams = false;

type Props = { params: Promise<{ file: string[] }> };

export async function generateStaticParams() {
  return (await markdown.files()).map((path) => ({
    file: path.slice(1).split('/'),
  }));
}

export async function GET(_request: Request, { params }: Props) {
  const { file } = await params;
  return (await markdown.serve(`/${file.join('/')}`)) ?? notFound();
}
