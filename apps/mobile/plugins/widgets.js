const {
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
} = require('expo/config-plugins');
const { cpSync, mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

/**
 * TipMe's widgets are an app of their own inside this one, as Apple asks (ADR-0023): a second target in the Xcode
 * project, with the files in modules/home-widgets/widget. The project is made again from nothing at every build
 * (ios/ isn't kept), so it is added here and not by hand.
 */
const NAME = 'TipMeWidgets';
/** Where the app leaves the day for them; both must be let in. The app's own id is in it, and never changes. */
const GROUP = 'group.xyz.usetipme.app';
/** What the phone may wake TipMe for: Keeper's name for it, in modules/home-widgets/ios. */
const TASK = 'xyz.usetipme.app.widgets';
const SOURCES = ['Kept.swift', 'Widgets.swift'];
const RESOURCES = ['Assets.xcassets', 'Manrope_600SemiBold.ttf'];

const plist = (entries) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${entries.map(([key, value]) => `  <key>${key}</key>\n  ${value}`).join('\n')}
</dict>
</plist>
`;
const string = (words) => `<string>${words}</string>`;
const list = (one) => `<array>${string(one)}</array>`;

function writeWidgets(app, ios, { version, build }) {
  const to = path.join(ios, NAME);
  mkdirSync(to, { recursive: true });
  const own = path.join(app, 'modules/home-widgets');
  const files = [
    path.join(own, 'ios/Kept.swift'),
    path.join(own, 'widget/Widgets.swift'),
    path.join(own, 'widget/Assets.xcassets'),
    // A widget has none of the app's letters unless it carries them.
    path.join(
      app,
      'node_modules/@expo-google-fonts/manrope/600SemiBold/Manrope_600SemiBold.ttf',
    ),
  ];
  for (const file of files)
    cpSync(file, path.join(to, path.basename(file)), { recursive: true });
  writeFileSync(
    path.join(to, 'Info.plist'),
    plist([
      ['CFBundleDevelopmentRegion', string('en')],
      ['CFBundleDisplayName', string('TipMe')],
      ['CFBundleExecutable', string('$(EXECUTABLE_NAME)')],
      ['CFBundleIdentifier', string('$(PRODUCT_BUNDLE_IDENTIFIER)')],
      ['CFBundleInfoDictionaryVersion', string('6.0')],
      ['CFBundleName', string('$(PRODUCT_NAME)')],
      ['CFBundlePackageType', string('$(PRODUCT_BUNDLE_PACKAGE_TYPE)')],
      // The store refuses a widget whose numbers aren't its app's.
      ['CFBundleShortVersionString', string(version)],
      ['CFBundleVersion', string(build)],
      [
        'NSExtension',
        `<dict><key>NSExtensionPointIdentifier</key>${string('com.apple.widgetkit-extension')}</dict>`,
      ],
      ['UIAppFonts', list('Manrope_600SemiBold.ttf')],
    ]),
  );
  writeFileSync(
    path.join(to, `${NAME}.entitlements`),
    plist([
      ['com.apple.security.application-groups', list(GROUP)],
      // With the phone locked it shows none of what is in them.
      [
        'com.apple.developer.default-data-protection',
        string('NSFileProtectionComplete'),
      ],
    ]),
  );
}

function addTarget(project, bundleId) {
  if (project.pbxTargetByName(`"${NAME}"`)) return project;
  const { objects } = project.hash.project;
  // The library writes who needs whom only into lists that are already there.
  objects.PBXTargetDependency ??= {};
  objects.PBXContainerItemProxy ??= {};
  const target = project.addTarget(NAME, 'app_extension', NAME, bundleId);
  const group = project.addPbxGroup(
    [...SOURCES, ...RESOURCES, 'Info.plist', `${NAME}.entitlements`],
    NAME,
    NAME,
  );
  project.addToPbxGroup(
    group.uuid,
    project.getFirstProject().firstProject.mainGroup,
  );
  project.addBuildPhase(
    SOURCES,
    'PBXSourcesBuildPhase',
    'Sources',
    target.uuid,
  );
  project.addBuildPhase(
    RESOURCES,
    'PBXResourcesBuildPhase',
    'Resources',
    target.uuid,
  );
  project.addBuildPhase(
    [],
    'PBXFrameworksBuildPhase',
    'Frameworks',
    target.uuid,
  );
  const lists = project.pbxXCConfigurationList();
  const configurations = project.pbxXCBuildConfigurationSection();
  for (const { value } of lists[target.pbxNativeTarget.buildConfigurationList]
    .buildConfigurations)
    Object.assign(configurations[value].buildSettings, {
      INFOPLIST_FILE: `${NAME}/Info.plist`,
      CODE_SIGN_ENTITLEMENTS: `${NAME}/${NAME}.entitlements`,
      CODE_SIGN_STYLE: 'Automatic',
      // What they draw with came with iOS 17; the app itself still runs on 16.4, without them.
      IPHONEOS_DEPLOYMENT_TARGET: '17.0',
      TARGETED_DEVICE_FAMILY: '"1,2"',
      SWIFT_VERSION: '6.0',
      APPLICATION_EXTENSION_API_ONLY: 'YES',
      CLANG_ENABLE_MODULES: 'YES',
      ...(configurations[value].name === 'Release'
        ? {
            SWIFT_OPTIMIZATION_LEVEL: '"-O"',
            SWIFT_COMPILATION_MODE: 'wholemodule',
          }
        : { SWIFT_OPTIMIZATION_LEVEL: '"-Onone"' }),
    });
  return project;
}

module.exports = (config) => {
  config = withEntitlementsPlist(config, (it) => {
    it.modResults['com.apple.security.application-groups'] = [GROUP];
    return it;
  });
  config = withInfoPlist(config, (it) => {
    const also = (key, one) => {
      it.modResults[key] = [...new Set([...(it.modResults[key] ?? []), one])];
    };
    also('BGTaskSchedulerPermittedIdentifiers', TASK);
    also('UIBackgroundModes', 'fetch');
    return it;
  });
  return withXcodeProject(config, (it) => {
    writeWidgets(it.modRequest.projectRoot, it.modRequest.platformProjectRoot, {
      version: it.version ?? '1.0.0',
      build: it.ios?.buildNumber ?? '1',
    });
    addTarget(it.modResults, `${it.ios.bundleIdentifier}.widgets`);
    return it;
  });
};
Object.assign(module.exports, { addTarget, writeWidgets, GROUP, NAME, TASK });
