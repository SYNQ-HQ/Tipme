import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkWebhookUrl,
  isPublicAddress,
  webhookHostProblem,
} from '../dist/index.js';

// Outgoing webhooks (public API step 5): where TipMe's servers may send a developer's events. Never a
// private, loopback, link-local, metadata or reserved address, by name, by literal or by DNS.

test('public IPv4 and IPv6 addresses pass', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '102.89.1.10', '2606:4700::1111'])
    assert.equal(isPublicAddress(ip), true, ip);
});

test('private, loopback, link-local, metadata, shared, documentation and reserved addresses are refused', () => {
  for (const ip of [
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '100.100.100.200',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.8',
    '192.0.2.10',
    '192.168.1.1',
    '198.18.0.1',
    '198.51.100.7',
    '203.0.113.9',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '64:ff9b::a9fe:a9fe',
    'fc00::1',
    'fd00:ec2::254',
    'fe80::1',
    'ff02::1',
    '2001:db8::1',
    '2001::1',
    '2002:a9fe:a9fe::1',
    'not an ip',
  ])
    assert.equal(isPublicAddress(ip), false, ip);
});

test('local names and private literals are refused before any lookup', () => {
  for (const host of [
    'localhost',
    'LOCALHOST',
    'api.localhost',
    'printer.local',
    'metadata.google.internal',
    'router.lan',
    'box.home.arpa',
    'intranet',
    '127.0.0.1',
    '[::1]',
    '169.254.169.254',
  ])
    assert.notEqual(webhookHostProblem(host), null, host);
  assert.equal(webhookHostProblem('hooks.example.com'), null);
  assert.equal(webhookHostProblem('8.8.8.8'), null);
});

const lookupOf = (table) => async (host) => {
  if (!(host in table))
    throw Object.assign(new Error('nx'), { code: 'ENOTFOUND' });
  return table[host].map((address) => ({
    address,
    family: address.includes(':') ? 6 : 4,
  }));
};

test('a URL is checked by shape, host and every address its name resolves to', async () => {
  const lookup = lookupOf({
    'hooks.example.com': ['93.184.215.14'],
    'mixed.example.com': ['93.184.215.14', '10.0.0.5'],
    'rebind.example.com': ['169.254.169.254'],
    'six.example.com': ['::1'],
  });
  assert.deepEqual(
    await checkWebhookUrl('https://hooks.example.com/tipme', lookup),
    {
      ok: true,
      host: 'hooks.example.com',
      addresses: [{ address: '93.184.215.14', family: 4 }],
    },
  );
  const refused = async (url) => (await checkWebhookUrl(url, lookup)).reason;
  assert.equal(await refused('http://hooks.example.com/tipme'), 'url');
  assert.equal(await refused('https://localhost/hook'), 'host');
  assert.equal(await refused('https://2130706433/hook'), 'address');
  assert.equal(await refused('https://0x7f.0.0.1/hook'), 'address');
  assert.equal(await refused('https://[::ffff:7f00:1]/hook'), 'address');
  assert.equal(await refused('https://mixed.example.com/hook'), 'address');
  assert.equal(await refused('https://rebind.example.com/hook'), 'address');
  assert.equal(await refused('https://six.example.com/hook'), 'address');
  assert.equal(await refused('https://nowhere.example.com/hook'), 'dns');
});

test('an IP literal URL is checked without a lookup', async () => {
  let looked = false;
  const result = await checkWebhookUrl('https://8.8.8.8/hook', async () => {
    looked = true;
    return [];
  });
  assert.equal(result.ok, true);
  assert.equal(looked, false);
});
