import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wiredRoutes } from '@tipme/database';
import { giftCollectionsFor } from '../dist/giving/gift-collection.provider.js';

// TipMe Giving, phase 2 slice 1 (Task 4): one gift collection per route. Until the You collect
// collection is wired (Task 6), only the pretend provider's direct route can take a gift, and a copy
// wired to the real partner takes none, on either route, so production can't take a real gift.

const pretend = {
  async initializeGiftCheckout() {
    throw new Error('not called');
  },
  async verifyTransaction() {
    throw new Error('not called');
  },
};

test('on the pretend provider only the direct route is wired', () => {
  const collections = giftCollectionsFor('mock', {
    mock: pretend,
    bachs: null,
  });
  assert.deepEqual(wiredRoutes(collections), { direct: true, collect: false });
  assert.equal(collections.direct.name, 'mock');
});

test('a copy wired to the real partner has no route wired', () => {
  for (const name of ['bachs-sandbox', 'bachs-live']) {
    const collections = giftCollectionsFor(name, {
      mock: pretend,
      bachs: null,
    });
    assert.deepEqual(
      wiredRoutes(collections),
      { direct: false, collect: false },
      name,
    );
    assert.equal(collections.direct.name, name);
    assert.equal(collections.collect.name, name);
  }
});
