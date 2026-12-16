import { loader } from 'fumadocs-core/source';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';
import { defineDocs } from 'fumadocs-mdx/macro';
import { openapi } from './openapi';
import { referenceSlug } from './public-document.mjs';

const docs = defineDocs({
  dir: 'content/docs',
  docs: { schema: pageSchema },
  meta: { schema: metaSchema },
});

// Pages sit at the site root (docs.usetipme.xyz/quick-start), so the API's error links
// (https://docs.usetipme.xyz/errors#CODE) point at a root page.
export const source = loader(
  {
    docs: docs.toFumadocsSource(),
    openapi: await openapi.staticSource({
      baseDir: 'reference',
      per: 'operation',
      // /reference/get-pages-handle rather than the generated operation id (Pages.page).
      name: (output) =>
        output.type === 'operation'
          ? referenceSlug(output.item.method, output.item.path)
          : referenceSlug('webhook', output.item.name),
    }),
  },
  {
    baseUrl: '/',
    plugins: [openapi.loaderPlugin()],
  },
);
