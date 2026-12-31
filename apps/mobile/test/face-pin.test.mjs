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
  assert.ok(asks < read.indexOf('find(with: context)'));
  assert.ok(asks < read.indexOf('return .pin('));
  // The look before that says only whether there is one.
  assert.match(read, /if find\(with: quiet\)\.status == errSecItemNotFound/);
  assert.equal(swift.match(/SecItemCopyMatching\(/g)?.length, 1);
  assert.match(swift, /\.biometryCurrentSet/);
  assert.match(swift, /kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly/);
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
