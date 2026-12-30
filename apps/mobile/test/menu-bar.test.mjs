import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const { asksForMenus } = createRequire(import.meta.url)(
  '../plugins/menu-bar.js',
);

test('the iPad’s menu bar is asked for from the app’s own delegate, once', () => {
  const swift = `internal import Expo
import React

@main
class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {
  var window: UIWindow?
}
`;
  const made = asksForMenus(swift);
  assert.match(made, /^internal import MenuBar\ninternal import Expo\n/);
  assert.match(made, /override func buildMenu\(with builder: UIMenuBuilder\)/);
  assert.match(made, /MenuBar\.build\(builder\)/);
  // Chosen under a sheet, a command would take away what is being written in it.
  assert.match(
    made,
    /canPerformAction[\s\S]*#selector\(tipMeMenuChosen\(_:\)\)[\s\S]*!MenuBar\.isCovered/,
  );
  assert.match(made, /@objc func tipMeMenuChosen[\s\S]*MenuBar\.choose\(/);
  // Escape is heard here too, and never listed: whatever has the keyboard may use it first.
  assert.match(
    made,
    /override var keyCommands: \[UIKeyCommand\]\?[\s\S]*MenuBar\.escape\(#selector\(tipMeEscape\)\)/,
  );
  assert.match(made, /@objc func tipMeEscape\(\)[\s\S]*MenuBar\.leave\(\)/);
  assert.equal(asksForMenus(made), made);
  assert.throws(() => asksForMenus('another app'));
  const config = readFileSync(
    new URL('../app.config.ts', import.meta.url),
    'utf8',
  );
  assert.match(config, /'\.\/plugins\/menu-bar\.js'/);
});
