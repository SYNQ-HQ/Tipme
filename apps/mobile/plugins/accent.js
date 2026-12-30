const { withFinalizedMod } = require('expo/config-plugins');
const {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} = require('node:fs');
const path = require('node:path');

/**
 * What the iPhone itself draws for the app (the main button of a question, the date picker, the text cursor)
 * is Apple's blue until the app names its own colour. It takes it from the picture catalogue, and only from
 * there, so TipMe's purple is put in it here.
 */
const NAME = 'TipMePurple';
const HEX = ['0x7A', '0x32', '0xF9'];
const SETTING = 'ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME';
const ICON = /^([ \t]*)ASSETCATALOG_COMPILER_APPICON_NAME = .*;$/gm;

/** Named in every build that has the app's icon: the app's own, not an extension's. */
function namesAccent(project) {
  if (project.includes(SETTING)) return project;
  if (project.search(ICON) < 0)
    throw new Error('plugins/accent.js: no build of the app’s own was found.');
  return project.replace(
    ICON,
    (line, indent) => `${line}\n${indent}${SETTING} = ${NAME};`,
  );
}

module.exports = (config) =>
  withFinalizedMod(config, [
    'ios',
    (made) => {
      const { platformProjectRoot, projectName } = made.modRequest;
      const folder = path.join(
        platformProjectRoot,
        projectName,
        'Images.xcassets',
        `${NAME}.colorset`,
      );
      mkdirSync(folder, { recursive: true });
      const [red, green, blue] = HEX;
      writeFileSync(
        path.join(folder, 'Contents.json'),
        JSON.stringify({
          colors: [
            {
              idiom: 'universal',
              color: {
                'color-space': 'srgb',
                components: { red, green, blue, alpha: '1.000' },
              },
            },
          ],
          info: { author: 'expo', version: 1 },
        }),
      );
      const xcode = readdirSync(platformProjectRoot).find((one) =>
        one.endsWith('.xcodeproj'),
      );
      const file = path.join(platformProjectRoot, xcode, 'project.pbxproj');
      writeFileSync(file, namesAccent(readFileSync(file, 'utf8')));
      return made;
    },
  ]);
module.exports.namesAccent = namesAccent;
