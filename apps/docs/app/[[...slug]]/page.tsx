import { Callout } from 'fumadocs-ui/components/callout';
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from 'fumadocs-ui/layouts/docs/page';
import { createRelativeLink } from 'fumadocs-ui/mdx';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { OpenAPIPage } from '@/components/api-page';
import { getMDXComponents } from '@/components/mdx';
import { DOCS_HOST, markdownUrl } from '@/lib/llms';
import { source } from '@/lib/source';

type Props = { params: Promise<{ slug?: string[] }> };

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (!page) notFound();

  if (page.type === 'openapi') {
    return (
      <DocsPage full>
        <DocsTitle>{page.data.title}</DocsTitle>
        {/* The operation's own description shows below, from the OpenAPI file. */}
        <DocsBody>
          <Callout title="Try it isn’t on these pages yet">
            Call this route from your own computer with a test key, as in the{' '}
            <Link href="/quick-start">quick start</Link>.
          </Callout>
          <OpenAPIPage {...page.data.getOpenAPIPageProps()} />
        </DocsBody>
        <MarkdownLink url={page.url} />
      </DocsPage>
    );
  }

  const { body: MDX, toc } = await page.data.load();
  return (
    <DocsPage toc={toc} full={page.data.full}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <MDX
          components={getMDXComponents({ a: createRelativeLink(source, page) })}
        />
      </DocsBody>
      <MarkdownLink url={page.url} />
    </DocsPage>
  );
}

function MarkdownLink({ url }: { url: string }) {
  return (
    <p className="tm-markdown">
      <a href={markdownUrl(url)}>View this page as Markdown</a>
    </p>
  );
}

export function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (!page) notFound();
  return {
    title: page.data.title,
    description: page.data.description,
    alternates: {
      types: { 'text/markdown': `${DOCS_HOST}${markdownUrl(page.url)}` },
    },
  };
}
