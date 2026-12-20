// Prints /embed/v1.js's Subresource Integrity hash (public API step 7). The builder's snippets read
// the committed EMBED_V1_SRI in src/lib/embed/embed-version.ts; test/embed-script.test.mjs checks
// the two agree. v1.js is frozen once merged: a change ships as v2.js with its own hash.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const file = readFileSync(new URL('../public/embed/v1.js', import.meta.url));
console.log(`sha384-${createHash('sha384').update(file).digest('base64')}`);
