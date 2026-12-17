import { createDatabase, mailSealing } from '@tipme/database';
import { loadWorkerConfig } from '../config.js';
import {
  fillOptionsFrom,
  runFillBankAccountNames,
} from '../handlers/fill-bank-account-names.js';
import { workerBachsProvider } from '../job-worker.js';

// The bank holder-name backfill (owner, 13 Dec 2026; docs/runbooks/bank-name-check.md). Run by
// hand in the worker's container, with its environment. A dry run unless `--write`. Reads only from
// the payment partner (a destination's record, a bank lookup); never moves money. Prints counts only.
//
//   node apps/worker/dist/scripts/fill-bank-account-names.js                  (dry run, one batch)
//   node apps/worker/dist/scripts/fill-bank-account-names.js --write          (up to 500 reads)
//   node apps/worker/dist/scripts/fill-bank-account-names.js --write --batch=20 --max=100 --pause-ms=500
const options = fillOptionsFrom(process.argv.slice(2));
const config = loadWorkerConfig(process.env);
// The provider this copy runs, as the payout-setup job reads it: never another environment's.
const bachs = workerBachsProvider(config);
const provider = bachs?.name === config.PAYMENT_PROVIDER ? bachs : null;
if (!provider) {
  console.error(
    'No payment partner is configured for this copy: there is nothing to read names from.',
  );
  process.exit(1);
}
const handle = createDatabase(config.DATABASE_URL, { max: 1 });
try {
  await runFillBankAccountNames({
    db: handle.db,
    sealing: mailSealing(Buffer.from(config.MAIL_SEAL_KEY, 'base64')),
    provider,
    options,
    print: (line) => console.log(line),
  });
} catch (error) {
  console.error(`Filling bank holder names failed: ${(error as Error).name}`);
  process.exitCode = 1;
} finally {
  await handle.close();
}
