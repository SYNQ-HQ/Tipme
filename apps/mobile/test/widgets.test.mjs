import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  globSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('..', import.meta.url));
const SHARED = path.join(app, 'modules/home-widgets/ios/Kept.swift');
const ANDROID =
  'modules/home-widgets/android/src/main/java/xyz/usetipme/widgets';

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

/** What Gradle brought to this computer when it last built the app: enough to run a Kotlin file without a phone. */
function kotlin() {
  const kept = path.join(homedir(), '.gradle/caches/modules-2/files-2.1');
  const newest = (group, name) =>
    globSync(`${group}/${name}/2.*/*/${name}-*.jar`, { cwd: kept })
      .concat(globSync(`${group}/${name}/1.*/*/${name}-*.jar`, { cwd: kept }))
      .filter((jar) => !/-(sources|javadoc)\.jar$/.test(jar));
  const versions = newest('org.jetbrains.kotlin', 'kotlin-compiler-embeddable');
  for (const compiler of versions) {
    const version = compiler.split('/')[2];
    const same = (name) =>
      newest('org.jetbrains.kotlin', name).find((jar) =>
        jar.includes(`/${version}/`),
      );
    const jars = [
      compiler,
      same('kotlin-stdlib'),
      same('kotlin-script-runtime'),
      same('kotlin-daemon-embeddable'),
      newest('org.jetbrains.kotlin', 'kotlin-reflect')[0],
      newest('org.jetbrains.kotlinx', 'kotlinx-coroutines-core-jvm')[0],
      newest('org.jetbrains', 'annotations')[0] ??
        globSync('org.jetbrains/annotations/*/*/*.jar', { cwd: kept })[0],
    ];
    if (jars.every(Boolean)) return jars.map((jar) => path.join(kept, jar));
  }
  return null;
}
const jars = kotlin();
test(
  'what Android’s widgets say, and when they stop saying it',
  { skip: !jars && 'needs a computer that has built the Android app' },
  () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'tipme-widgets-'));
    try {
      execFileSync('java', [
        '-cp',
        jars.join(path.delimiter),
        'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
        '-no-stdlib',
        '-no-reflect',
        '-nowarn',
        '-cp',
        jars[1],
        '-d',
        folder,
        path.join(app, ANDROID, 'Kept.kt'),
        path.join(app, 'test/widgets.kt'),
      ]);
      const said = execFileSync(
        'java',
        ['-cp', [folder, jars[1]].join(path.delimiter), 'WidgetsKt'],
        { encoding: 'utf8' },
      );
      assert.equal(said, 'tried\n');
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

test('Android’s widgets are for the first screen only, empty until TipMe has read, and never show made-up money', () => {
  const res = 'modules/home-widgets/android/src/main/res';
  const kinds = readdirSync(path.join(app, res, 'xml'));
  assert.deepEqual(kinds, [
    'balance_widget.xml',
    'code_widget.xml',
    'today_widget.xml',
  ]);
  for (const kind of kinds) {
    const about = read(`${res}/xml/${kind}`);
    // Not on a screen anyone passing can read.
    assert.match(about, /widgetCategory="home_screen"/);
    assert.match(
      read(`${res}/xml-v36/${kind}`),
      /widgetCategory="home_screen\|not_keyguard"/,
    );
    assert.match(about, /initialLayout="@layout\/widget_closed"/);
  }
  for (const file of readdirSync(path.join(app, res, 'layout')))
    if (!file.endsWith('_preview.xml'))
      assert.doesNotMatch(
        read(`${res}/layout/${file}`),
        /android:text="₦|\d tips/,
        file,
      );
});

test('the money and the sign-in stay out of Android’s logs and its shared places', () => {
  for (const file of readdirSync(path.join(app, ANDROID))) {
    const words = read(`${ANDROID}/${file}`);
    assert.doesNotMatch(words, /\bLog\.|println|MODE_WORLD|getExternal/, file);
  }
  const manifest = read(
    'modules/home-widgets/android/src/main/AndroidManifest.xml',
  );
  // Android asks for the widgets; nobody else may open the page that shares the link.
  assert.match(manifest, /ShareLink"[^>]*exported="false"/s);
});
