import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const { writeLaunchScreen, startWithWhiteClock } = createRequire(
  import.meta.url,
)('../plugins/launch-screen.js');
const read = (file) =>
  readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('the launch screen is the top of Home: purple above, the phone’s own ground below, no words and no logo', () => {
  const app = mkdtempSync(path.join(tmpdir(), 'tipme-launch-'));
  mkdirSync(path.join(app, 'Images.xcassets'));
  writeLaunchScreen(app);
  const story = readFileSync(path.join(app, 'SplashScreen.storyboard'), 'utf8');
  assert.match(story, /launchScreen="YES"/);
  // expo-splash-screen keeps this one up until the app is ready, and finds it by this name.
  assert.match(story, /storyboardIdentifier="SplashScreenViewController"/);
  assert.match(story, /firstAttribute="height" constant="277"/);
  // Follows light and dark by itself.
  assert.match(story, /systemColor="systemGroupedBackgroundColor"/);
  assert.doesNotMatch(story, /<label|SplashScreenLogo/);
  const set = path.join(app, 'Images.xcassets', 'LaunchTop.imageset');
  assert.deepEqual(readdirSync(set).sort(), ['Contents.json', 'top.png']);
});

test('the clock is white on it until a page says otherwise', () => {
  const swift =
    'class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {\n}\n';
  const made = startWithWhiteClock(swift);
  assert.match(made, /override func createRootViewController/);
  assert.match(
    made,
    /preferredStatusBarStyle: UIStatusBarStyle \{ \.lightContent \}/,
  );
  assert.equal(startWithWhiteClock(made), made);
  assert.throws(() => startWithWhiteClock('struct App {}'), /AppDelegate/);
});

test('the app is built with it, and Waiting is as tall as it', () => {
  assert.match(read('app.config.ts'), /'\.\/plugins\/launch-screen\.js'/);
  assert.match(read('src/ui/purple.ios.tsx'), /TOP = 277;/);
});
