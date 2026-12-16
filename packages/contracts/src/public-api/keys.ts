/**
 * Public API keys (spec 2026-12-16-public-api-design, "Keys"). A key is a fixed prefix, 32 random
 * bytes in base62 and a 6-character checksum, so TipMe's own checks (and secret scanners) can tell
 * a real key from noise without a database read. Pure code: no Node or browser runtime needed.
 */

export const API_KEY_MODES = ['test', 'live'] as const;
export type ApiKeyMode = (typeof API_KEY_MODES)[number];

export const API_KEY_KINDS = ['secret', 'publishable'] as const;
export type ApiKeyKind = (typeof API_KEY_KINDS)[number];

const KIND_TAG: Record<ApiKeyKind, 'sk' | 'pk'> = {
  secret: 'sk',
  publishable: 'pk',
};

const ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** 32 bytes need 43 base62 characters (62^43 > 2^256). */
export const API_KEY_BODY_LENGTH = 43;
export const API_KEY_CHECKSUM_LENGTH = 6;

const KEY_PATTERN = new RegExp(
  `^tm_(test|live)_(sk|pk)_[0-9A-Za-z]{${API_KEY_BODY_LENGTH + API_KEY_CHECKSUM_LENGTH}}$`,
);

/** `tm_live_sk_` and the like. */
export const apiKeyPrefix = (mode: ApiKeyMode, kind: ApiKeyKind): string =>
  `tm_${mode}_${KIND_TAG[kind]}_`;

function toBase62(value: bigint, width: number): string {
  let out = '';
  let rest = value;
  while (rest > 0n) {
    out = ALPHABET[Number(rest % 62n)] + out;
    rest /= 62n;
  }
  return out.padStart(width, '0');
}

/** Bytes as base62, left-padded with zeros to the width the byte count needs (43 for 32 bytes). */
export function base62(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  const width = Math.ceil((bytes.length * 8) / Math.log2(62));
  return toBase62(value, width);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (IEEE) of the text's characters; keys are ASCII only. */
export function crc32(text: string): number {
  let crc = 0xffffffff;
  for (let i = 0; i < text.length; i++)
    crc =
      (CRC_TABLE[(crc ^ text.charCodeAt(i)) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** The checksum of a key's prefix and body: CRC-32 in base62, 6 characters. */
export const apiKeyChecksum = (prefixAndBody: string): string =>
  toBase62(BigInt(crc32(prefixAndBody)), API_KEY_CHECKSUM_LENGTH);

/** A whole key from its random body (43 base62 characters). */
export function formatApiKey(
  mode: ApiKeyMode,
  kind: ApiKeyKind,
  body: string,
): string {
  const head = `${apiKeyPrefix(mode, kind)}${body}`;
  return `${head}${apiKeyChecksum(head)}`;
}

/** The mode, kind and last four of a well-formed key whose checksum matches; null otherwise. */
export function parseApiKey(
  text: string,
): { mode: ApiKeyMode; kind: ApiKeyKind; last4: string } | null {
  const match = KEY_PATTERN.exec(text);
  if (!match) return null;
  const head = text.slice(0, -API_KEY_CHECKSUM_LENGTH);
  if (apiKeyChecksum(head) !== text.slice(-API_KEY_CHECKSUM_LENGTH))
    return null;
  return {
    mode: match[1] as ApiKeyMode,
    kind: match[2] === 'sk' ? 'secret' : 'publishable',
    last4: text.slice(-4),
  };
}
