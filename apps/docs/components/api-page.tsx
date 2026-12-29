'use client';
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
import { phpExample } from '@/lib/php-example';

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

// "Try it" stays off for now: the console must only ever accept test keys (spec "Try it"), and turning
// it on is its own change.
export const OpenAPIPage = createOpenAPIPage({
  playground: { enabled: false },
  codeUsages,
});
