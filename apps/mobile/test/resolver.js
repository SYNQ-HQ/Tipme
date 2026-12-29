// Metro's rules (metro.config.js), for the tests.
const fs = require('node:fs');
const path = require('node:path');
// The motion package picks its plain-JavaScript half in tests with this.
const motion = require('react-native-reanimated/jest/resolver');
const app = path.resolve(__dirname, '..');
const web = path.resolve(app, '../web/src');
const swaps = path.join(app, 'src/swaps');
const ENDS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];
const isFile = (file) =>
  fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
const find = (base) => ENDS.map((end) => base + end).find(isFile);
// Which phone this run is: jest puts its endings (".ios.tsx") before the plain ones.
const phoneOf = (options) =>
  options.extensions?.some((end) => end.startsWith('.ios.'))
    ? 'ios'
    : 'android';
/** One of the app's own files: that phone's version, else the one both share. */
const findOwn = (base, options) => {
  const own = `.${phoneOf(options)}`;
  return find(base + own) ?? find(base);
};
const STAND_INS = {
  'next/navigation': 'src/native/next-navigation.ts',
  'next/link': 'src/native/next-link.tsx',
  'next/image': 'src/native/next-link.tsx',
  'node:crypto': 'src/stubs/node-crypto.ts',
  '@tipme/ui': 'src/stubs/tipme-ui.ts',
};
const ONE = /^(@babel\/runtime|react|react-dom|react-native|qrcode)(\/|$)/;

module.exports = (name, options) => {
  if (STAND_INS[name]) return path.join(app, STAND_INS[name]);
  const from = options.basedir;
  let rel = null;
  if (name.startsWith('~/'))
    return (
      findOwn(path.join(app, 'src', name.slice(2)), options) ??
      options.defaultResolver(name, options)
    );
  if (name.startsWith('@web/')) return find(path.join(web, name.slice(5)));
  if (name.startsWith('@/')) rel = name.slice(2);
  else if (from.startsWith(web) && name.startsWith('.'))
    rel = path.relative(web, path.resolve(from, name));
  if (rel !== null) {
    const found =
      find(path.join(swaps, rel.replace(/\.tsx?$/, ''))) ??
      find(path.join(web, rel));
    if (found) return found;
  }
  const basedir = ONE.test(name) && !from.startsWith(app) ? app : from;
  return motion(name, { ...options, basedir });
};
