import { readFileSync, writeFileSync } from 'node:fs';
import { buildPublicOpenApi, createPublicOpenApiApp } from './openapi.js';

// pnpm api:public-openapi           writes docs/api/public-openapi.json
// pnpm api:public-openapi --check   fails when the committed file is stale (CI)
const target = new URL(
  '../../../../docs/api/public-openapi.json',
  import.meta.url,
);
const app = await createPublicOpenApiApp();
const text = `${JSON.stringify(buildPublicOpenApi(app), null, 2)}\n`;
await app.close();
if (process.argv.includes('--check')) {
  let committed = '';
  try {
    committed = readFileSync(target, 'utf8');
  } catch {
    // Missing counts as stale.
  }
  if (committed !== text) {
    console.error(
      'docs/api/public-openapi.json is stale: run pnpm api:public-openapi and commit it.',
    );
    process.exit(1);
  }
  console.log('docs/api/public-openapi.json is up to date.');
} else {
  writeFileSync(target, text);
  console.log('Wrote docs/api/public-openapi.json');
}
