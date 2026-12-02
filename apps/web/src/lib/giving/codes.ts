import { GIVING_COPY } from '@tipme/contracts/copy';

// TipMe Giving, Task 10 (spec §6.1, §6.4): the codes an organisation prints. Pure, so unit tests load
// it. The giving page resolves every one of these paths (Task 8), and a printed code never breaks:
// a category or branch that closes later falls back to the organisation's page (G-R33).

export interface GivingCode {
  label: string;
  /** `/give/grace/ikeja/offering` */
  path: string;
  /** The web's origin, the path and `?src=qr`, so a scan is told from a link (Task 9). */
  url: string;
}

/**
 * One code for the organisation, then one per organisation-wide category; then, per branch, the
 * branch's own and one per category it shows (the organisation's, then its branch-only ones).
 * `branches` is null when branches aren't in force (Free, or Pro with them off): branch-only
 * categories then print nothing. The caller passes only what givers see: open branches, and
 * categories neither hidden nor archived.
 */
export function givingCodes(
  origin: string,
  org: { slug: string; name?: string },
  branches: { slug: string; name: string }[] | null,
  categories: { slug: string; name: string; branchSlug: string | null }[],
): GivingCode[] {
  const code = (label: string, ...parts: string[]): GivingCode => {
    const path = `/give/${[org.slug, ...parts].map(encodeURIComponent).join('/')}`;
    return { label, path, url: `${origin}${path}?src=qr` };
  };
  const everywhere = categories.filter((c) => c.branchSlug === null);
  const codes = [
    code(org.name ?? org.slug),
    ...everywhere.map((c) => code(c.name, c.slug)),
  ];
  for (const branch of branches ?? []) {
    codes.push(code(branch.name, branch.slug));
    for (const c of [
      ...everywhere,
      ...categories.filter((c) => c.branchSlug === branch.slug),
    ])
      codes.push(code(`${branch.name} · ${c.name}`, branch.slug, c.slug));
  }
  return codes;
}

/**
 * What a printed giving sign says (drawn by business-sign.ts's `drawLocationSign`): the
 * organisation's name, the code's place (the organisation's own code invites a choice), and
 * "Scan to give" under the code. The code always encodes `url`.
 */
export function givingSignWords(
  code: GivingCode,
  organisation: { slug: string; name: string },
): { url: string; business: string; location: string; tagline: string } {
  const own = code.path === `/give/${encodeURIComponent(organisation.slug)}`;
  return {
    url: code.url,
    business: organisation.name,
    location: own ? GIVING_COPY.setup.codes.orgLine : code.label,
    tagline: GIVING_COPY.setup.codes.scanLine,
  };
}
