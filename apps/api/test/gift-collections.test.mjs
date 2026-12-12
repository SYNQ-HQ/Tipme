import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wiredRoutes } from '@tipme/database';
import { giftCollectionsFor } from '../dist/giving/gift-collection.provider.js';

// TipMe Giving, phase 2: one gift collection per route. The pretend provider and a sandbox copy
// with the partner wired take gifts on both routes; a live copy takes none, on either route, so
// production can't take a real gift.

const db = { tag: 'db' };

const pretend = {
  name: 'mock',
  async initializeGiftCheckout() {
    throw new Error('not called');
  },
  async verifyTransaction() {
    throw new Error('not called');
  },
};

test('on the pretend provider both routes are wired', () => {
  const collections = giftCollectionsFor('mock', {
    mock: pretend,
    bachs: null,
    db,
  });
  assert.deepEqual(wiredRoutes(collections), { direct: true, collect: true });
  assert.equal(collections.direct.name, 'mock');
  assert.equal(collections.collect.name, 'mock');
});

test('a copy wired to the real partner without its adapter has no route wired', () => {
  for (const name of ['bachs-sandbox', 'bachs-live']) {
    const collections = giftCollectionsFor(name, {
      mock: pretend,
      bachs: null,
      db,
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

test('a sandbox copy with the partner wired takes gifts on both routes, each recorded as bachs', () => {
  const bachs = {
    name: 'bachs-sandbox',
    async initializeCollectCheckout() {
      throw new Error('not called');
    },
    async verifyTransaction() {
      throw new Error('not called');
    },
  };
  const collections = giftCollectionsFor('bachs-sandbox', {
    mock: pretend,
    bachs,
    db,
  });
  assert.deepEqual(wiredRoutes(collections), { direct: true, collect: true });
  assert.equal(collections.direct.name, 'bachs');
  assert.equal(collections.collect.name, 'bachs');
});

test('a live copy takes no gift on either route', () => {
  const bachs = {
    name: 'bachs-live',
    async initializeCollectCheckout() {
      throw new Error('not called');
    },
    async verifyTransaction() {
      throw new Error('not called');
    },
  };
  const collections = giftCollectionsFor('bachs-live', {
    mock: pretend,
    bachs,
    db,
  });
  assert.deepEqual(wiredRoutes(collections), { direct: false, collect: false });
});
