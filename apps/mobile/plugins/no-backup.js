const { withAppDelegate } = require('expo/config-plugins');

/**
 * Someone's sign-in stays on this phone, as on Android (allowBackup: false). iPhone keeps an app's
 * cookies in Library/Cookies, which goes into iCloud and computer backups unless the folder says no.
 * Said at every start: iOS may forget it when it writes the folder again.
 */
const MARK = '// TipMe: the sign-in is not for backups.';
const BEFORE =
  /^([ \t]*)return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/m;

function keepSignInOutOfBackups(swift) {
  if (swift.includes(MARK)) return swift;
  if (!BEFORE.test(swift))
    throw new Error(
      'plugins/no-backup.js: AppDelegate.swift has changed; find a new place for it.',
    );
  return swift.replace(BEFORE, (line, indent) =>
    [
      MARK,
      'if var cookies = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first?',
      '  .appendingPathComponent("Cookies", isDirectory: true) {',
      '  try? FileManager.default.createDirectory(at: cookies, withIntermediateDirectories: true)',
      '  var values = URLResourceValues()',
      '  values.isExcludedFromBackup = true',
      '  try? cookies.setResourceValues(values)',
      '}',
      '',
    ]
      .map((text) => (text ? indent + text : ''))
      .join('\n')
      .concat('\n', line),
  );
}

module.exports = (config) =>
  withAppDelegate(config, (delegate) => {
    delegate.modResults.contents = keepSignInOutOfBackups(
      delegate.modResults.contents,
    );
    return delegate;
  });
module.exports.keepSignInOutOfBackups = keepSignInOutOfBackups;
