import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

/** What /api/receipt-look/<handle>?for=redesign answers for Ada's page in a style. */
export function lookIn(
  style: string,
  mode: 'auto' | 'light' | 'dark' = 'auto',
): { style: string; css: string; preload: string | null } {
  const script = join(__dirname, 'pub-looks.mjs');
  return JSON.parse(
    execFileSync(process.execPath, ['--no-warnings', script, style, mode], {
      encoding: 'utf8',
    }),
  );
}
