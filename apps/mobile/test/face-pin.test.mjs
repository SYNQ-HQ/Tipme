import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { noKotlin, runKotlin } from './kotlin.mjs';

// ADR-0022. A simulator's keychain gives the PIN without a look, so nothing that runs in one would notice this gone.
test('the kept PIN is read only with a face the app itself has just asked for', () => {
  const swift = readFileSync(
    new URL('../modules/face-pin/ios/FacePinModule.swift', import.meta.url),
    'utf8',
  );
  const read = swift.slice(
    swift.indexOf('static func read('),
    swift.indexOf('private static func find('),
  );
  const asks = read.indexOf('evaluatePolicy(');
  assert.ok(asks > 0);
  assert.ok(asks < read.indexOf('find(place, with: context)'));
  assert.ok(asks < read.indexOf('return .pin('));
  // The look before that says only whether there is one.
  assert.match(
    read,
    /if find\(place, with: quiet\)\.status == errSecItemNotFound/,
  );
  assert.equal(swift.match(/SecItemCopyMatching\(/g)?.length, 1);
  assert.match(swift, /\.biometryCurrentSet/);
  assert.match(swift, /kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly/);
});

const source = (file) =>
  readFileSync(new URL(`../modules/face-pin/${file}`, import.meta.url), 'utf8');

// ADR-0025. The app's own PIN is kept as a mark, made with a key that can't leave the phone.
test('the app PIN’s key stays on this phone, and is never made by a try', () => {
  const swift = source('ios/AppPinModule.swift');
  assert.match(swift, /kSecAttrAccessibleWhenUnlockedThisDeviceOnly/);
  assert.match(swift, /HMAC<SHA256>/);
  assert.match(swift, /guard make else \{ return nil \}/);
  const kotlin = source(
    'android/src/main/java/xyz/usetipme/facepin/AppPinModule.kt',
  );
  assert.match(kotlin, /KeyGenerator\.getInstance\([^)]*, STORE\)/);
  assert.match(kotlin, /if \(!make\) return null/);
  for (const words of [swift, kotlin])
    assert.doesNotMatch(words, /\bLog\.|println|print\(|NSLog/);
});
// The locked page is a window over the app's own: only that one's clock is changed.
test('Android colours the clock of the window in front, and leaves the app’s own', () => {
  const kotlin = source(
    'android/src/main/java/xyz/usetipme/facepin/AppPinModule.kt',
  );
  const clock = /AsyncFunction\("clock"\)[\s\S]*?\n    \}\n/.exec(kotlin)?.[0];
  assert.ok(clock);
  assert.match(clock, /getGlobalWindowViews\(\)/);
  assert.match(clock, /!== activity\.window\.decorView/);
  assert.match(clock, /APPEARANCE_LIGHT_STATUS_BARS/);
  assert.match(clock, /Build\.VERSION_CODES\.R/);
});
test('the withdrawal PIN and the app’s lock are kept apart', () => {
  for (const [file, places] of [
    ['ios/FacePinModule.swift', /"withdrawal-pin"[\s\S]*"app-lock"/],
    [
      'android/src/main/java/xyz/usetipme/facepin/FacePinModule.kt',
      /"withdrawal-pin"[\s\S]*"app-lock"/,
    ],
  ])
    assert.match(source(file), places);
  // Forgetting one must not take the other's note.
  assert.doesNotMatch(
    source('android/src/main/java/xyz/usetipme/facepin/FacePinModule.kt'),
    /\.clear\(\)/,
  );
});

// A list of names with two values each is refused by what carries it to Kotlin, and then nothing at all is kept.
test('Android is told what it is kept for in plain words', () => {
  const kotlin = source(
    'android/src/main/java/xyz/usetipme/facepin/FacePinModule.kt',
  );
  for (const what of ['keep', 'read', 'forget'])
    assert.match(
      kotlin,
      new RegExp(`AsyncFunction\\("${what}"\\)[^{]*\\{ place: String`),
    );
  assert.doesNotMatch(kotlin, /Enumerable/);
});

// Android's keystore itself refuses to open the key without the finger; what must hold is that it is asked to.
test('on Android the kept PIN opens only with the finger the key was made for', () => {
  const kotlin = readFileSync(
    new URL(
      '../modules/face-pin/android/src/main/java/xyz/usetipme/facepin/FacePinModule.kt',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(kotlin, /setUserAuthenticationRequired\(true\)/);
  assert.match(kotlin, /setInvalidatedByBiometricEnrollment\(true\)/);
  assert.match(
    kotlin,
    /setUserAuthenticationParameters\(0, KeyProperties\.AUTH_BIOMETRIC_STRONG\)/,
  );
  assert.match(kotlin, /setAllowedAuthenticators\(BIOMETRIC_STRONG\)/);
  // Opened by the box's own answer, never by one made beside it.
  assert.equal(kotlin.match(/\.doFinal\(/g)?.length, 2);
  assert.match(kotlin, /cryptoObject\?\.cipher/);
  assert.match(kotlin, /CryptoObject\(cipher\)/);
  assert.doesNotMatch(kotlin, /\bLog\.|println/);
});

test(
  'what the phone would open it with, where it has a finger reader and a face camera',
  { skip: noKotlin },
  () => {
    const at = (file) => fileURLToPath(new URL(file, import.meta.url));
    const said = runKotlin(
      [
        at(
          '../modules/face-pin/android/src/main/java/xyz/usetipme/facepin/Which.kt',
        ),
        at('face-pin.kt'),
      ],
      'Face_pinKt',
    );
    assert.equal(said, 'tried\n');
  },
);
