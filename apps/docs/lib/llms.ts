import { llms } from 'fumadocs-core/source';
import { operationMarkdown } from './operation-markdown.mjs';
import { source } from './source';

export const DOCS_HOST = 'https://docs.usetipme.xyz';

/** Where a page's Markdown copy is: /quick-start.md, and /index.md for the first page. */
export const markdownUrl = (url: string) =>
  url === '/' ? '/index.md' : `${url.replace(/\/$/, '')}.md`;

/** /llms.txt (the list of pages), /llms-full.txt (all of them) and <page>.md for each page. */
export const markdown = llms(source, {
  renderUrl: (item) => `${DOCS_HOST}${item.url}`,
  async renderPage(page) {
    if (page.type === 'openapi') {
      const { operations } = page.data.getOpenAPIPageProps();
      const { bundled } = page.data.getSchema();
      return (operations ?? [])
        .map(({ method, path }) => operationMarkdown(bundled, method, path))
        .join('\n');
    }
    const text = await page.data.getText('processed');
    return `# ${page.data.title}\n\n${page.data.description ?? ''}\n\n${text.trim()}\n`;
  },
});
