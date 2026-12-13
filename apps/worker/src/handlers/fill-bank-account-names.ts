import type {
  AccountNameFillLog,
  BankNameBackfillProvider,
  Database,
  MailSealing,
} from '@tipme/database';
import { fillBankAccountNames } from '@tipme/database';

/*
 * The bank holder-name backfill (owner, 13 Dec 2026), run by hand (scripts/fill-bank-account-names):
 * a dry run unless `--write`. A dry run reads one batch from the partner and writes nothing. A
 * written run goes batch by batch, paused between reads, until no bank is left, `--max` reads are
 * spent, a batch reads nothing, or the partner's rate limit ends a batch. Safe to stop and run again:
 * it carries on where it left off. Lines carry counts only.
 */

export interface FillOptions {
  write: boolean;
  /** Reads per batch. */
  batch: number;
  /** Reads in this run, all batches together. */
  max: number;
  /** Pause between two reads, in milliseconds. */
  pauseMs: number;
}

const DEFAULTS: FillOptions = {
  write: false,
  batch: 50,
  max: 500,
  pauseMs: 250,
};
const LIMITS = {
  batch: [1, 200],
  max: [1, 10_000],
  pauseMs: [0, 60_000],
} as const;
type NumberOption = keyof typeof LIMITS;
const FLAGS: Record<string, NumberOption> = {
  '--batch': 'batch',
  '--max': 'max',
  '--pause-ms': 'pauseMs',
};

/** The command line's options. Anything unknown, or a number out of range, throws. */
export function fillOptionsFrom(argv: readonly string[]): FillOptions {
  const options = { ...DEFAULTS };
  for (const arg of argv) {
    if (arg === '--write') {
      options.write = true;
      continue;
    }
    const [flag = '', raw] = arg.split('=', 2);
    const key = Object.hasOwn(FLAGS, flag) ? FLAGS[flag] : undefined;
    const value = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!key || !(value >= LIMITS[key][0] && value <= LIMITS[key][1]))
      throw new Error(`${arg} is not a valid option`);
    options[key] = value;
  }
  return options;
}

export async function runFillBankAccountNames(deps: {
  db: Database;
  sealing: MailSealing;
  provider: Pick<
    BankNameBackfillProvider,
    'name' | 'payoutDestinationDetails' | 'resolveBankAccount'
  >;
  options: FillOptions;
  print: (line: string) => void;
  /** Replaced in tests. */
  fill?: typeof fillBankAccountNames;
}): Promise<{
  checked: number;
  filled: number;
  failed: number;
  unresolvable: number;
  left: number;
}> {
  const fill = deps.fill ?? fillBankAccountNames;
  const { options } = deps;
  const log: AccountNameFillLog = (entry) => deps.print(JSON.stringify(entry));
  const totals = { checked: 0, filled: 0, failed: 0, unresolvable: 0, left: 0 };
  for (;;) {
    const maxReads = options.write
      ? Math.min(options.batch, options.max - totals.checked)
      : options.batch;
    const result = await fill(deps.db, {
      provider: deps.provider,
      sealing: deps.sealing,
      dryRun: !options.write,
      maxReads,
      pauseMs: options.pauseMs,
      log,
    });
    totals.checked += result.checked;
    totals.filled += result.filled;
    totals.failed += result.failed;
    totals.unresolvable += result.unresolvable;
    totals.left = result.left;
    if (
      !options.write ||
      result.stopped !== null ||
      result.checked === 0 ||
      result.left === 0 ||
      totals.checked >= options.max
    )
      break;
  }
  deps.print(
    options.write
      ? `Filled ${totals.filled} holder name(s); ${totals.failed} failed (${totals.unresolvable} with no full account number to look up); ${totals.left} left. Run again to carry on.`
      : `Dry run: of ${totals.checked} bank(s) read, ${totals.filled} would get a name and ${totals.failed} could not be read (${totals.unresolvable} with no full account number to look up); ${totals.left} bank(s) have no name yet. Run again with --write to save them.`,
  );
  return totals;
}
