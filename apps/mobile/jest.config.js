// The app's own tests. `@/x` finds the same file Metro does (metro.config.js): the phone version when there
// is one, else the website's.
const preset = require('jest-expo/jest-preset');
// jest-expo turns tsconfig's paths into rules of its own; ours are for types only, the resolver does the finding.
const moduleNameMapper = Object.fromEntries(
  Object.entries(preset.moduleNameMapper).filter(([rule]) =>
    rule.includes('react-native'),
  ),
);

// The app won't be read without an address (app.config.ts). This one is answered inside the tests (test/made-up).
process.env.TIPME_API = 'https://api.test';

module.exports = {
  ...preset,
  moduleNameMapper,
  // The first test of a file compiles every screen when nothing is kept from an earlier run.
  testTimeout: 30_000,
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  resolver: '<rootDir>/test/resolver.js',
  setupFiles: [...preset.setupFiles, '<rootDir>/test/setup.ts'],
  // The website's and the packages' files are source here, so they are compiled too.
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|standard-navigation|react-native-svg|uuid|zod))',
  ],
};
