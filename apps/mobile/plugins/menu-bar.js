const { withAppDelegate } = require('expo/config-plugins');

/**
 * iPadOS asks the app's own delegate what is in its menu bar, and last of all whether a thing in it can be chosen:
 * whatever has the keyboard passes that on. The answers are modules/menu-bar's, which knows what the page that is
 * open has to offer. The Escape key is heard here for the same reason, once nothing nearer has used it.
 */
const IMPORT = 'internal import MenuBar\n';
const FIRST = /^(?:internal )?import /m;
const CLASS =
  /^(class AppDelegate: ExpoAppDelegate[^{]*\{\n)(  var window: UIWindow\?\n)/m;
const BUILD = `
  override func buildMenu(with builder: UIMenuBuilder) {
    super.buildMenu(with: builder)
    MenuBar.build(builder)
  }

  /// Under a sheet, a question or a picture that fills the screen, nothing in the menus can be chosen.
  override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    guard action == #selector(tipMeMenuChosen(_:)) else {
      return super.canPerformAction(action, withSender: sender)
    }
    return !MenuBar.isCovered
  }

  @objc func tipMeMenuChosen(_ sender: UICommand) {
    MenuBar.choose(sender)
  }

  override var keyCommands: [UIKeyCommand]? {
    (super.keyCommands ?? []) + [MenuBar.escape(#selector(tipMeEscape))]
  }

  @objc func tipMeEscape() {
    MenuBar.leave()
  }
`;

function asksForMenus(swift) {
  if (swift.includes(IMPORT)) return swift;
  if (!FIRST.test(swift) || !CLASS.test(swift))
    throw new Error(
      'plugins/menu-bar.js: AppDelegate.swift has changed; find a new place for it.',
    );
  return swift
    .replace(FIRST, (line) => IMPORT + line)
    .replace(CLASS, (all) => all + BUILD);
}

module.exports = (config) =>
  withAppDelegate(config, (delegate) => {
    delegate.modResults.contents = asksForMenus(delegate.modResults.contents);
    return delegate;
  });
module.exports.asksForMenus = asksForMenus;
