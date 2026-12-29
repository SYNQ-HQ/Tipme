'use client';
import { createHighlights } from 'fumadocs-core/highlight/highlights';
import { createCodeUsageGeneratorRegistry } from 'fumadocs-openapi/requests/generators';
import { csharp } from 'fumadocs-openapi/requests/generators/csharp';
import { curl } from 'fumadocs-openapi/requests/generators/curl';
import { go } from 'fumadocs-openapi/requests/generators/go';
import { java } from 'fumadocs-openapi/requests/generators/java';
import { javascript } from 'fumadocs-openapi/requests/generators/javascript';
import { python } from 'fumadocs-openapi/requests/generators/python';
import { ruby } from 'fumadocs-openapi/requests/generators/ruby';
import { rust } from 'fumadocs-openapi/requests/generators/rust';
import { createOpenAPIPage } from 'fumadocs-openapi/ui';
import { KEY_PLACEHOLDER, TryItKey, tryItKey } from '@/components/try-it-key';
import { safeHighlighter } from '@/lib/highlighter.mjs';
import { phpExample } from '@/lib/php-example';
import { tryItRequest } from '@/lib/try-it.mjs';

// The same languages, in the same order, as the guides. Rust is extra: the library writes it for free.
const codeUsages = createCodeUsageGeneratorRegistry();
codeUsages.add('curl', curl);
codeUsages.add('js', javascript);
codeUsages.add('python', python);
codeUsages.add('php', { label: 'PHP', lang: 'php', generate: phpExample });
codeUsages.add('go', go);
codeUsages.add('java', java);
codeUsages.add('csharp', csharp);
codeUsages.add('ruby', ruby);
codeUsages.add('rust', rust);

// "Try it" calls the live API from this page. The key goes in here, at the last moment, and only if
// lib/try-it.mjs says that key may make that request.
export const OpenAPIPage = createOpenAPIPage({
  highlighter: safeHighlighter(createHighlights()),
  playground: {
    authProviders: [
      {
        render: TryItKey,
        onRequest: (data) => {
          data.header.Authorization = KEY_PLACEHOLDER;
        },
      },
    ],
    fetchOptions: {
      onRequestInit: (init) => tryItRequest(tryItKey(), init),
    },
  },
  codeUsages,
});
