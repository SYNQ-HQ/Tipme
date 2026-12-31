import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const here = path.resolve(import.meta.dirname, '..');

/** Android's alone, with no half for the iPhone, whose own switch and menu are the phone's. */
const ALONE = [
  'src/ui/acts.tsx',
  'src/ui/fab.tsx',
  'src/ui/menu-box.tsx',
  'src/ui/switch.tsx',
];

// A file with a twin for the iPhone is Android's alone. The iPhone's type check leaves exactly those out.
test('the iPhone’s type check leaves out Android’s half of each pair, and nothing else', () => {
  const { exclude } = JSON.parse(
    readFileSync(path.join(here, 'tsconfig.ios.json'), 'utf8'),
  );
  const pairs = globSync('src/**/*.ios.{ts,tsx}', { cwd: here })
    .map((file) => file.replace(/\.ios\.tsx?$/, ''))
    .flatMap((name) => [`${name}.ts`, `${name}.tsx`])
    .filter((file) => existsSync(path.join(here, file)));
  assert.ok(pairs.length > 10);
  assert.deepEqual(
    exclude.filter((one) => one.startsWith('src/')).sort(),
    [...pairs, ...ALONE].sort(),
  );
});

// React Native has these on Android too, where they only throw: a test that stands in for one can't tell.
test('no page of both phones asks an iPhone for something', () => {
  const only =
    /\b(ActionSheetIOS|findNodeHandle|DynamicColorIOS|InputAccessoryView|Alert\.prompt\()/;
  assert.deepEqual(
    globSync('src/**/*.{ts,tsx}', { cwd: here })
      .filter((file) => !/\.ios\.tsx?$/.test(file))
      .filter((file) => only.test(readFileSync(path.join(here, file), 'utf8'))),
    [],
  );
});
