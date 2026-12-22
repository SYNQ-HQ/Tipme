import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withToken } from '../src/lib/receipt-token.ts';

const page = { origin: 'https://tipme.example' };
const denied = () => {
  throw new Error('denied');
};
const to = (url, kept) => withToken(url, 'tip-1', 'secret', page, kept);

test('a token this tab keeps is in no address', () => {
  const url = 'https://tipme.example/pay/tip-1';
  assert.equal(
    to(url, () => 'secret'),
    url,
  );
});

test('where it can’t be kept, it goes in the fragment of TipMe’s own page for that tip', () => {
  for (const kept of [denied, () => null]) {
    assert.equal(
      to('https://tipme.example/pay/tip-1', kept),
      'https://tipme.example/pay/tip-1#t=secret',
    );
    assert.equal(
      to('/tip/tip-1', kept),
      'https://tipme.example/tip/tip-1#t=secret',
    );
  }
});

test('never on a partner’s address, or another page', () => {
  for (const url of [
    'https://partner.example/pay/tip-1',
    'https://tipme.example/pay/tip-2',
    'https://tipme.example/mock-checkout/x',
  ])
    assert.equal(to(url, denied), url);
});
