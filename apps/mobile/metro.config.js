const { getDefaultConfig } = require('expo/metro-config');
const fs = require('node:fs');
const path = require('node:path');

// One brain, two faces: the app's screens are its own, and the rules, words and steps behind them are
// the website's own files (docs/adr/ADR-0018). `@/x` is apps/web/src/x unless apps/mobile/src/swaps/x
// exists: the phone version of a file that needs a browser. `@web/x` is always the website's.
const root = path.resolve(__dirname, '../..');
const web = path.join(root, 'apps/web/src');
const swaps = path.join(__dirname, 'src/swaps');
const ENDS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];
const isFile = (file) =>
  fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
const find = (base) => ENDS.map((end) => base + end).find(isFile);
/** The swap for a path under apps/web/src, whatever ending either has. */
const swapFor = (rel) => find(path.join(swaps, rel.replace(/\.tsx?$/, '')));

const config = getDefaultConfig(__dirname);
config.watchFolders = [
  path.join(root, 'apps/web/src'),
  path.join(root, 'packages'),
  path.join(root, 'node_modules'),
];
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')];

// One copy of each: two Reacts in one app break every hook.
const ONE = /^(react|react-dom|react-native|qrcode)(\/|$)/;
const STAND_INS = {
  'next/navigation': path.join(__dirname, 'src/native/next-navigation.ts'),
  'next/link': path.join(__dirname, 'src/native/next-link.tsx'),
  'next/image': path.join(__dirname, 'src/native/next-link.tsx'),
  'node:crypto': path.join(__dirname, 'src/stubs/node-crypto.ts'),
  '@tipme/ui': path.join(__dirname, 'src/stubs/tipme-ui.ts'),
};
const file = (filePath) => ({ type: 'sourceFile', filePath });

config.resolver.resolveRequest = (context, name, platform) => {
  if (STAND_INS[name]) return file(STAND_INS[name]);
  // The iPhone has its own map of pages, at the same addresses (src/app-ios).
  if (platform === 'ios' && name === 'expo-router/_ctx')
    return file(path.join(__dirname, 'src/native/routes.ios.ts'));
  // One of the app's own files: `x.ios.tsx` is the iPhone's version of `x.tsx`.
  if (name.startsWith('~/')) {
    const base = path.join(__dirname, 'src', name.slice(2));
    const found = find(`${base}.${platform}`) ?? find(base);
    if (found) return file(found);
  }
  if (name.startsWith('@web/')) {
    const found = find(path.join(web, name.slice(5)));
    if (found) return file(found);
  }
  const fromWeb = context.originModulePath.startsWith(web + path.sep);
  let rel = null;
  if (name.startsWith('@/')) rel = name.slice(2);
  else if (fromWeb && name.startsWith('.'))
    rel = path.relative(
      web,
      path.resolve(path.dirname(context.originModulePath), name),
    );
  if (rel !== null) {
    const found = swapFor(rel) ?? find(path.join(web, rel));
    if (found) return file(found);
  }
  if (
    ONE.test(name) &&
    !context.originModulePath.startsWith(__dirname + path.sep)
  )
    return context.resolveRequest(
      { ...context, originModulePath: path.join(__dirname, 'index.ts') },
      name,
      platform,
    );
  return context.resolveRequest(context, name, platform);
};

module.exports = config;
