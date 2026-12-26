// Prints a look for pub-looks.ts: `node pub-looks.mjs <style> <mode>`. Playwright can't load the
// contracts' ES modules from a spec; Node can.
import {
  DESIGN_CHECK_VERSION,
  STUDIO_STYLES,
  studioTokens,
} from '../../packages/contracts/dist/index.js';
import { pubLook } from '../../apps/web/src/lib/pub-look.ts';

const [style, mode] = process.argv.slice(2);
const profile = {
  handle: 'ada',
  displayName: 'Ada Okafor',
  plan: STUDIO_STYLES[style].plan,
  studio: {
    document: { v: 2, style, accent: null, mode, cover: 'yours', blocks: [] },
    palette: studioTokens(style, null),
    images: {},
    checkVersion: DESIGN_CHECK_VERSION,
  },
};
process.stdout.write(JSON.stringify(pubLook(profile, '')));
