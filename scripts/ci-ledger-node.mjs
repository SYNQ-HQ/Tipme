// node --test reporter for the integration shards' ledger (scripts/test-integration.mjs): one JSON
// line per top-level test or suite, with its file relative to the working directory, whether it
// passed and how long it took. A file that throws on import reports as one failed entry for that
// file, so the ledger names every file that ran. The runner compares these files with the shard's
// list, and scripts/ci-timings.mjs turns the durations into scripts/timings/integration.json.
import { relative, sep } from 'node:path';

export default async function* ledger(source) {
  for await (const event of source) {
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    if (event.data.nesting !== 0 || !event.data.file) continue;
    const file = relative(process.cwd(), event.data.file).split(sep).join('/');
    yield `${JSON.stringify({
      file,
      name: event.data.name,
      ok: event.type === 'test:pass',
      ms: event.data.details?.duration_ms ?? 0,
    })}\n`;
  }
}
