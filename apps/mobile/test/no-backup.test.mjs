import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { keepSignInOutOfBackups } = createRequire(import.meta.url)(
  '../plugins/no-backup.js',
);
const START = `  ) -> Bool {
    let delegate = ReactNativeDelegate()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
`;

test('the iPhone app marks its cookies as not for backups before anything else starts', () => {
  const made = keepSignInOutOfBackups(START);
  const mark = made.indexOf('isExcludedFromBackup = true');
  assert.ok(mark > 0);
  assert.match(made, /appendingPathComponent\("Cookies", isDirectory: true\)/);
  assert.ok(mark < made.indexOf('return super.application('));
  // Made twice (a second prebuild), it is there once.
  assert.equal(keepSignInOutOfBackups(made), made);
});

test('a start-up file it doesn’t know stops the build, not quietly nothing', () => {
  assert.throws(
    () => keepSignInOutOfBackups('@main struct App {}'),
    /AppDelegate/,
  );
});

test('the app is built with it, and Android keeps no backup either', () => {
  const config = readFileSync(
    new URL('../app.config.ts', import.meta.url),
    'utf8',
  );
  assert.match(config, /'\.\/plugins\/no-backup\.js'/);
  assert.match(config, /allowBackup: false/);
});
