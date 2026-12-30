import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('..', import.meta.url));
const SHARED = path.join(app, 'modules/home-widgets/ios/Kept.swift');

// The Swift both the app and its widgets have, run on a Mac. CI's Linux has no Swift; it reads the rest.
test(
  'what the widgets say, and when they stop saying it',
  { skip: process.platform !== 'darwin' && 'needs a Mac' },
  () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'tipme-widgets-'));
    try {
      const made = path.join(folder, 'tries');
      execFileSync('xcrun', [
        'swiftc',
        '-swift-version',
        '6',
        '-parse-as-library',
        SHARED,
        path.join(app, 'test/widgets.swift'),
        '-o',
        made,
      ]);
      assert.equal(execFileSync(made, { encoding: 'utf8' }), 'tried\n');
    } finally {
      rmSync(folder, { recursive: true });
    }
  },
);

const need = createRequire(import.meta.url);
const read = (file) => readFileSync(path.join(app, file), 'utf8');

test('the widgets get the app’s own numbers, words and letters', () => {
  const { writeWidgets, GROUP, NAME, TASK } = need('../plugins/widgets.js');
  const folder = mkdtempSync(path.join(tmpdir(), 'tipme-widgets-'));
  try {
    writeWidgets(app, folder, { version: '1.2.3', build: '45' });
    const its = (file) => readFileSync(path.join(folder, NAME, file), 'utf8');
    assert.match(
      its('Info.plist'),
      /ShortVersionString<\/key>\s*<string>1\.2\.3</,
    );
    assert.match(its('Info.plist'), /CFBundleVersion<\/key>\s*<string>45</);
    assert.match(its(`${NAME}.entitlements`), new RegExp(`<string>${GROUP}<`));
    // Locked, a phone shows nothing of theirs.
    assert.match(its(`${NAME}.entitlements`), /NSFileProtectionComplete</);
    // One file of words for both, never two.
    assert.equal(
      its('Kept.swift'),
      read('modules/home-widgets/ios/Kept.swift'),
    );
    for (const file of [
      'Widgets.swift',
      'Assets.xcassets',
      'Manrope_600SemiBold.ttf',
    ])
      assert.ok(existsSync(path.join(folder, NAME, file)), file);
  } finally {
    rmSync(folder, { recursive: true });
  }
  // The same names on every side of it.
  assert.ok(read('modules/home-widgets/ios/Kept.swift').includes(`"${GROUP}"`));
  assert.ok(
    read('modules/home-widgets/ios/HomeWidgetsModule.swift').includes(
      `"${TASK}"`,
    ),
  );
  assert.match(read('app.config.ts'), /'\.\/plugins\/widgets\.js'/);
});

test('nothing the widgets are given is the sign-in, and they ask no server', () => {
  const widget = read('modules/home-widgets/widget/Widgets.swift');
  const shared = read('modules/home-widgets/ios/Kept.swift');
  for (const words of [widget, shared])
    assert.doesNotMatch(words, /URLSession|HTTPCookie|import Security|SecItem/);
  // Not on a screen anyone passing can read.
  assert.equal(widget.match(/\n    \.away\(\)/g)?.length, 3);
  assert.match(widget, /disfavoredLocations\(\[\.lockScreen, \.standBy\]/);
});
