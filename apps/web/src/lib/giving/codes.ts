import type { GivingIcon } from '@tipme/contracts';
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
  /** The branch it is for; none for the whole organisation's. */
  branch?: string;
  /** The category it goes straight to; none where givers choose. */
  purpose?: string;
  icon?: GivingIcon;
}

type Part = { slug: string; name: string };
type CodeCategory = Part & { branchSlug: string | null; icon?: GivingIcon };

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
  branches: Part[] | null,
  categories: CodeCategory[],
): GivingCode[] {
  const code = (branch?: Part, category?: CodeCategory): GivingCode => {
    const parts = [branch, category].filter((part) => part !== undefined);
    const path = `/give/${[org, ...parts].map(({ slug }) => encodeURIComponent(slug)).join('/')}`;
    return {
      label:
        parts.map(({ name }) => name).join(' · ') || (org.name ?? org.slug),
      path,
      url: `${origin}${path}?src=qr`,
      ...(branch && { branch: branch.name }),
      ...(category && { purpose: category.name, icon: category.icon }),
    };
  };
  const everywhere = categories.filter((c) => c.branchSlug === null);
  const codes = [
    code(),
    ...everywhere.map((category) => code(undefined, category)),
  ];
  for (const branch of branches ?? []) {
    codes.push(code(branch));
    for (const c of [
      ...everywhere,
      ...categories.filter((c) => c.branchSlug === branch.slug),
    ])
      codes.push(code(branch, c));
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
