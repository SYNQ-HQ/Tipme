import { BlockList, isIP } from 'node:net';
import {
  webhookUrlShapeProblem,
  type WebhookUrlRefusal,
} from '@tipme/contracts';

/*
 * Where TipMe's servers may send a developer's webhooks (public API step 5; spec "Webhooks", Safety).
 * Only public unicast addresses: never private, loopback, link-local (cloud metadata lives there),
 * shared, documentation, multicast or reserved ones, by name, by IP literal or by what a name
 * resolves to. The API checks at registration; the worker checks again at every delivery and connects
 * to the address it checked, so a name that changes its answer can't reach an internal address.
 */

const refusedV4 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // shared (carrier-grade NAT; some clouds' metadata)
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (cloud metadata)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved and broadcast
] as const)
  refusedV4.addSubnet(network, prefix, 'ipv4');

// IPv6: only global unicast (2000::/3) is allowed, which already leaves out loopback, unspecified,
// IPv4-mapped and NAT64 forms, unique-local (fc00::/7), link-local and multicast. Within it, the
// ranges that tunnel to IPv4 or are for documentation are refused too.
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const refusedV6 = new BlockList();
for (const [network, prefix] of [
  ['2001::', 32], // Teredo
  ['2001:10::', 28], // ORCHID
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['3fff::', 20], // documentation
] as const)
  refusedV6.addSubnet(network, prefix, 'ipv6');

/** True only for a public unicast address TipMe may connect to. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !refusedV4.check(address, 'ipv4');
  if (family === 6)
    return globalV6.check(address, 'ipv6') && !refusedV6.check(address, 'ipv6');
  return false;
}

/** Names that are local by definition, whatever DNS says. */
const LOCAL_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.home.arpa',
  '.localdomain',
];

/** The URL host without IPv6 brackets, lower case. */
const bare = (host: string) => host.toLowerCase().replace(/^\[(.*)\]$/, '$1');

/**
 * A host refused before any lookup: a local name, a single label, or an IP literal that is not
 * public. Give it the host as `new URL()` parsed it, so numeric forms (`2130706433`, `0x7f.1`) are
 * already in dotted form.
 */
export function webhookHostProblem(
  host: string,
): Extract<WebhookUrlRefusal, 'host' | 'address'> | null {
  const name = bare(host).replace(/\.$/, '');
  if (isIP(name)) return isPublicAddress(name) ? null : 'address';
  if (
    name === '' ||
    name === 'localhost' ||
    !name.includes('.') ||
    LOCAL_SUFFIXES.some((suffix) => name.endsWith(suffix))
  )
    return 'host';
  return null;
}

export interface ResolvedAddress {
  address: string;
  family: number;
}

/** Every address a name resolves to (`dns.promises.lookup(host, { all: true })`). */
export type WebhookLookup = (
  host: string,
  options: { all: true },
) => Promise<ResolvedAddress[]>;

export type WebhookUrlCheck =
  | { ok: true; host: string; addresses: ResolvedAddress[] }
  | { ok: false; reason: WebhookUrlRefusal };

/**
 * The whole check: shape, host, then every address the name resolves to must be public (one private
 * answer among public ones refuses it). An IP literal is checked as it is, with no lookup.
 */
export async function checkWebhookUrl(
  url: string,
  lookup: WebhookLookup,
): Promise<WebhookUrlCheck> {
  const shape = webhookUrlShapeProblem(url);
  if (shape) return { ok: false, reason: shape };
  const host = bare(new URL(url).hostname).replace(/\.$/, '');
  const problem = webhookHostProblem(host);
  if (problem) return { ok: false, reason: problem };
  if (isIP(host))
    return {
      ok: true,
      host,
      addresses: [{ address: host, family: isIP(host) }],
    };
  let addresses: ResolvedAddress[];
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    return { ok: false, reason: 'dns' };
  }
  if (addresses.length === 0) return { ok: false, reason: 'dns' };
  if (!addresses.every(({ address }) => isPublicAddress(address)))
    return { ok: false, reason: 'address' };
  return { ok: true, host, addresses };
}
