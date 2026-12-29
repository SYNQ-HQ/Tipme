import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

// Fences for the public tip form (public-boards plan, PR 8): restyles must never move the pay path.
const src = new URL('../src/', import.meta.url).pathname;
const formPath = join(src, 'components/use-appreciation-form.ts');
const form = readFileSync(formPath, 'utf8');
// TipMe Giving (Task 18): a gift's checkout opens only from the start both giving forms share.
const giveStartPath = join(src, 'lib/giving/start-gift.ts');
const giveStart = readFileSync(giveStartPath, 'utf8');
// Public API step 3: a developer's hosted checkout opens the tip's checkout only from its Pay.
const hostedPath = join(src, 'app/checkout/[id]/use-hosted-checkout.ts');
const hosted = readFileSync(hostedPath, 'utf8');
// Own checkout (step 2): TipMe's payment page goes to the partner's own page only when our API says so.
const payFlowPath = join(src, 'lib/pay/pay-flow.ts');
const payFlow = readFileSync(payFlowPath, 'utf8');
const payView = readFileSync(join(src, 'app/pay/[tipId]/use-pay.ts'), 'utf8');

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(tsx?|mjs)$/.test(name) ? [path] : [];
  });
}

// A tip's way to pay: the address our API answered, with this tip's receipt token only where
// withToken allows it (receipt-token.test.mjs: TipMe's own page, when the tab can't keep it).
const LEAVE =
  /location\.assign\(\s*withToken\(\s*result\.data\.checkoutUrl,\s*result\.data\.tipId,\s*result\.data\.statusToken,?\s*\),?\s*\)/;

test('the tip form has exactly one way to pay: the address our API answered, after result.ok', () => {
  const assigns = form.match(/location\.assign\(/g) ?? [];
  assert.equal(assigns.length, 1);
  assert.match(form, LEAVE);
  const ok = form.indexOf('if (result.ok) {');
  const pay = form.search(LEAVE);
  assert.ok(ok > 0 && pay > ok, 'the redirect sits inside if (result.ok)');
  assert.doesNotMatch(form.slice(ok, pay), /\breturn\b/);
  assert.equal((form.match(/checkoutUrl/g) ?? []).length, 1);
});

test('nothing in the web app opens a checkout another way', () => {
  for (const file of sources(src)) {
    const text = readFileSync(file, 'utf8');
    const name = relative(src, file);
    assert.doesNotMatch(text, /window\.open\(/, name);
    // Forms post only to this site's own fixed paths (sign-up, the staging password), never to
    // a checkout link or another site.
    assert.doesNotMatch(text, /<form[^>]*\saction=(?!"\/[\w-]+")/, name);
    // Pro plan purchases have their own checkout (Settings > Plan, lib/pro-buy.ts); a tip's
    // checkout link is read only by the tip form. Giving Pro's buy flow moved unchanged into
    // sections/use-plan.ts, which today's Plan and the poster Plan (G12) both use.
    if (
      /checkoutUrl/.test(text) &&
      file !== formPath &&
      file !== giveStartPath &&
      file !== hostedPath &&
      file !== payFlowPath
    )
      assert.match(
        name,
        /(^|\/)(pro-[\w-]+\.ts|sections\/(plan\.tsx|use-plan\.ts)|dashboard-poster\/giving\/poster-giving-plan\.tsx)$/,
        name,
      );
  }
});

test('a gift has one way to pay, shared by both giving forms: the address our API answered, once the start is ok', () => {
  assert.equal((giveStart.match(/location\.assign\(/g) ?? []).length, 1);
  const refused = giveStart.indexOf('if (!result.ok) return result.code;');
  // That address, with the gift's receipt token only where withGiftToken allows it (gift-pay.test.mjs).
  const next = giveStart.search(
    /const next = withGiftToken\(\s*result\.data\.checkoutUrl,\s*result\.data\.giftId,\s*result\.data\.receiptToken,?\s*\);/,
  );
  const pay = giveStart.indexOf('location.assign(next)');
  assert.ok(
    refused > 0 && next > refused && pay > next,
    'the redirect follows the refusal',
  );
  assert.equal((giveStart.match(/\bnext\b *=/g) ?? []).length, 1);
  assert.equal((giveStart.match(/checkoutUrl/g) ?? []).length, 1);
  // Neither form opens anything itself.
  for (const path of [
    'components/giving/give-form.tsx',
    'components/pub/give-form.tsx',
  ]) {
    const text = readFileSync(join(src, path), 'utf8');
    assert.match(text, /startGiftAndLeave\(/, path);
    assert.doesNotMatch(
      text,
      /location\.(assign|replace|href)|checkoutUrl/,
      path,
    );
  }
});

test('the form refuses an amount the quote does not match', () => {
  assert.match(
    form,
    /Number\(current\.tipMinor\) !== amount \|\|\s*Number\(current\.payerTotalMinor\) !== amount/,
  );
});

test('the hosted checkout has one way to pay: the address our API answered, after result.ok', () => {
  assert.equal((hosted.match(/location\.assign\(/g) ?? []).length, 1);
  const ok = hosted.indexOf('if (result.ok) {');
  const pay = hosted.search(LEAVE);
  assert.ok(ok > 0 && pay > ok, 'the redirect sits inside if (result.ok)');
  assert.doesNotMatch(hosted.slice(ok, pay), /\breturn\b/);
  assert.equal((hosted.match(/checkoutUrl/g) ?? []).length, 1);
});

test('TipMe’s payment page leaves for the partner only with the address our API answered', () => {
  for (const [use] of payFlow.matchAll(/[^\n]*checkoutUrl[^\n]*/g))
    assert.match(
      use,
      /opened\.ui === 'hosted'\) (return )?away\(opened\.checkoutUrl\);/,
    );
  assert.equal((payFlow.match(/deps\.replace\(/g) ?? []).length, 1);
  assert.equal(
    (payView.match(/location\.(replace|assign)\(/g) ?? []).length,
    2,
  );
});

test('the payment page keeps the email and the secret out of storage, addresses and logs', () => {
  for (const [name, text] of [
    ['pay-view', payView],
    ['pay-flow', payFlow],
  ]) {
    assert.doesNotMatch(
      text,
      /console\.|track\(|localStorage|captureDeferred/,
      name,
    );
    for (const [call] of text.matchAll(/setItem\([^)]*\)[^)]*\)/g))
      assert.match(call, /setItem\(flagKey\(tipId\), flag\)/, name);
  }
});
