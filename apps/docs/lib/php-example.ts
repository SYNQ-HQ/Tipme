// The PHP example on each API reference page. The library brings the other languages but not PHP.

type Value = { value: unknown };

export interface ExampleRequest {
  method: string;
  url: string;
  header: Record<string, Value>;
  cookie: Record<string, Value>;
  body?: unknown;
  bodyMediaType?: string;
}

const quoted = (text: string) =>
  `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

/** A JSON value written as PHP, nested lines moved in by `pad`. */
function php(value: unknown, pad: string): string {
  if (typeof value === 'string') return quoted(value);
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const list = Array.isArray(value);
  const inner = `${pad}    `;
  const lines = list
    ? value.map((item) => `${inner}${php(item, inner)},`)
    : Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => `${inner}${quoted(key)} => ${php(item, inner)},`);
  // An empty PHP array is written as [], so an empty object needs its own word.
  if (lines.length === 0) return list ? '[]' : 'new stdClass()';
  return `[\n${lines.join('\n')}\n${pad}]`;
}

export function phpExample(request: ExampleRequest): string {
  const method = request.method.toUpperCase();
  const headers = Object.entries(request.header).map(
    ([name, { value }]) => `${name}: ${String(value)}`,
  );
  const cookies = Object.entries(request.cookie).map(
    ([name, { value }]) => `${name}=${String(value)}`,
  );
  if (cookies.length) headers.push(`Cookie: ${cookies.join('; ')}`);
  const sends = request.body !== undefined && request.bodyMediaType;
  if (sends) headers.push(`Content-Type: ${request.bodyMediaType}`);

  const options = ['    CURLOPT_RETURNTRANSFER => true,'];
  if (method !== 'GET')
    options.push(`    CURLOPT_CUSTOMREQUEST => ${quoted(method)},`);
  if (headers.length)
    options.push(`    CURLOPT_HTTPHEADER => ${php(headers, '    ')},`);
  if (sends)
    options.push(
      `    CURLOPT_POSTFIELDS => ${
        typeof request.body === 'string'
          ? quoted(request.body)
          : `json_encode(${php(request.body, '    ')})`
      },`,
    );

  return `<?php

$ch = curl_init(${quoted(request.url)});
curl_setopt_array($ch, [
${options.join('\n')}
]);

$response = curl_exec($ch);
if ($response === false) {
    throw new RuntimeException(curl_error($ch));
}

echo $response;`;
}
