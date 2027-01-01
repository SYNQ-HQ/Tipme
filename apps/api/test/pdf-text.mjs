/**
 * The text an uncompressed PDF draws, one string a page: each font's ToUnicode map read from its own
 * object, then every hex string in a TJ/Tj decoded with the font set by the last Tf.
 */
export function pdfTextOf(bytes) {
  const raw = bytes.toString('latin1');
  const objects = new Map();
  for (const match of raw.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g))
    objects.set(match[1], match[2]);
  const units = (hex) =>
    String.fromCharCode(...hex.match(/.{4}/g).map((u) => parseInt(u, 16)));
  const cmapOf = (ref) => {
    const body = objects.get(ref) ?? '';
    const map = new Map();
    for (const block of body.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
      for (const range of block[1].matchAll(
        /<([0-9a-f]+)> <([0-9a-f]+)> \[([^\]]*)\]/gi,
      )) {
        const start = parseInt(range[1], 16);
        [...range[3].matchAll(/<([0-9a-f]+)>/gi)].forEach((hex, index) =>
          map.set(start + index, units(hex[1])),
        );
      }
    for (const block of body.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
      for (const one of block[1].matchAll(/<([0-9a-f]+)> <([0-9a-f]+)>/gi))
        map.set(parseInt(one[1], 16), units(one[2]));
    return map;
  };
  // /F2 12 0 R in a resource dictionary → the font object → its /ToUnicode object.
  const fonts = new Map();
  for (const match of raw.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const font = objects.get(match[2]) ?? '';
    const unicode = /\/ToUnicode (\d+) 0 R/.exec(font);
    if (unicode) fonts.set(match[1], cmapOf(unicode[1]));
  }
  const textOf = (content) => {
    let current = new Map();
    let text = '';
    for (const op of content.matchAll(
      /\/(F\d+) [\d.]+ Tf|\[([^\]]*)\] TJ|<([0-9a-f]+)> Tj|\bET\b/gi,
    )) {
      if (op[1]) current = fonts.get(op[1]) ?? new Map();
      else if (op[0] === 'ET') text += '\n';
      else {
        const hexes =
          op[2] !== undefined
            ? [...op[2].matchAll(/<([0-9a-f]+)>/gi)].map((m) => m[1])
            : [op[3]];
        for (const hex of hexes)
          for (const glyph of hex.match(/.{4}/g) ?? [])
            text += current.get(parseInt(glyph, 16)) ?? '\uFFFD';
      }
    }
    return text;
  };
  const kids = /\/Kids \[([^\]]*)\]/.exec(raw)?.[1] ?? '';
  return [...kids.matchAll(/(\d+) 0 R/g)].map((kid) => {
    const contents = /\/Contents (\d+) 0 R/.exec(objects.get(kid[1]) ?? '');
    return textOf(objects.get(contents?.[1]) ?? '');
  });
}
