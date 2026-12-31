import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const { namesAccent } = createRequire(import.meta.url)('../plugins/accent.js');

test('the iPhone draws its own buttons in TipMe’s purple, in every build of the app', () => {
  const build = '\t\t\t\tASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;\n';
  const made = namesAccent(`Debug\n${build}Release\n${build}Notifier\n`);
  assert.equal(made.split('ACCENT_COLOR_NAME = TipMePurple;').length - 1, 2);
  assert.equal(namesAccent(made), made);
  assert.throws(() => namesAccent('another project'));
  const config = readFileSync(
    new URL('../app.config.ts', import.meta.url),
    'utf8',
  );
  assert.match(config, /'\.\/plugins\/accent\.js'/);
});
