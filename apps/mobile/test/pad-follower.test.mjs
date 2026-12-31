import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const here = path.resolve(import.meta.dirname, '..');

// Android: a second follower in a window over the page silences the page's own for good, once that window closes. Its
// button then stays where it was, behind the number pad or up in the middle of the page. The app's own reaches inside.
test('on Android only the app itself follows the number pad, and no window over it', () => {
  assert.deepEqual(
    globSync('src/**/*.tsx', { cwd: here })
      .filter((file) => !file.endsWith('.ios.tsx'))
      .filter((file) =>
        /<KeyboardProvider/.test(readFileSync(path.join(here, file), 'utf8')),
      ),
    ['src/app/_layout.tsx'],
  );
});
