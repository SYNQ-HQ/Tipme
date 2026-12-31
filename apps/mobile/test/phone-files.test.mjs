import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// What only a phone can show: the notice itself was seen on Android 16.
test('a kept file, a picture too, is one of the phone’s downloads, and the phone says so', () => {
  const kotlin = readFileSync(
    new URL(
      '../modules/phone-files/android/src/main/java/xyz/usetipme/files/PhoneFilesModule.kt',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(kotlin, /MediaStore\.Downloads\.getContentUri/);
  assert.doesNotMatch(kotlin, /DIRECTORY_PICTURES/);
  // Told once the file is whole, and a phone that won't tell has kept it all the same.
  const whole = kotlin.indexOf('IS_PENDING, 0');
  const tells = kotlin.indexOf('.addCompletedDownload(');
  assert.ok(whole > 0 && tells > whole);
});
