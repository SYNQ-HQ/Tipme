// The app's own tests, once as an iPhone and once as an Android phone. `@/x` finds the same file Metro does
// (metro.config.js): the phone version when there is one, else the website's.
// `x.ios.test.tsx` is about the iPhone alone, `x.android.test.tsx` about Android; any other runs on both.
//   pnpm exec jest test/home --selectProjects iPhone      one file, one phone
const { getAndroidPreset, getIOSPreset } = require('jest-expo/config');

// The app won't be read without an address (app.config.ts). This one is answered inside the tests (test/made-up).
process.env.TIPME_API = 'https://api.test';

const phone = (
  displayName,
  // The first two are for a whole run, not one phone's.
  { watchPlugins: _watch, passWithNoTests: _pass, ...preset },
  other,
) => ({
  ...preset,
  displayName,
  rootDir: __dirname,
  // jest-expo turns tsconfig's paths into rules of its own; ours are for types only, the resolver does the finding.
  moduleNameMapper: Object.fromEntries(
    Object.entries(preset.moduleNameMapper).filter(([rule]) =>
      rule.includes('react-native'),
    ),
  ),
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  testPathIgnorePatterns: ['/node_modules/', `\\.${other}\\.test\\.tsx?$`],
  resolver: '<rootDir>/test/resolver.js',
  setupFiles: [...preset.setupFiles, '<rootDir>/test/setup.ts'],
  // The website's and the packages' files are source here, so they are compiled too.
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|standard-navigation|react-native-svg|uuid|zod))',
  ],
});

module.exports = {
  // The first test of a file compiles every screen when nothing is kept from an earlier run.
  testTimeout: 30_000,
  projects: [
    phone('iPhone', getIOSPreset(), 'android'),
    phone('Android', getAndroidPreset(), 'ios'),
  ],
};
