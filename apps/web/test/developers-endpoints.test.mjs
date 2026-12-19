import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blankEndpoint,
  endpointBody,
  endpointFormOf,
} from '../src/lib/developers/endpoint-data.ts';

// Board D3's endpoint form: what an add and an edit send (fix round 1, M5: an edit can clear the
// description; the server keeps it when the field is left out, and stores '' as none).

const view = {
  id: 'we_000000000000000000000001',
  mode: 'test',
  url: 'https://shop.example.com/hooks',
  events: ['*'],
  description: 'Shop server',
  enabled: true,
  disabledReason: null,
  disabledAt: null,
  secretLast4: 'Ab9z',
  previousSecretUntil: null,
  createdAt: '2026-12-18T10:00:00.000Z',
};

test('an add leaves a blank description out', () => {
  const form = { ...blankEndpoint(), url: ' https://shop.example.com/h ' };
  assert.deepEqual(endpointBody(form), {
    url: 'https://shop.example.com/h',
    events: ['*'],
  });
  assert.deepEqual(endpointBody({ ...form, description: ' Shop ' }), {
    url: 'https://shop.example.com/h',
    events: ['*'],
    description: 'Shop',
  });
});

test('an edit that empties the description sends it empty, so it is cleared', () => {
  const form = { ...endpointFormOf(view), description: '   ' };
  assert.deepEqual(endpointBody(form, { edit: true }), {
    url: 'https://shop.example.com/hooks',
    events: ['*'],
    description: '',
  });
});

test('chosen events are sent as chosen', () => {
  const form = {
    ...blankEndpoint(),
    url: 'https://a.example.com',
    every: false,
  };
  assert.deepEqual(endpointBody(form).events, [
    'checkout.paid',
    'checkout.expired',
  ]);
});
