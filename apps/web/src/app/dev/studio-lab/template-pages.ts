/**
 * The page-template test pages (templates spec §6.1; plan Task 3, ruling T3-I2): one builder for
 * the lab's `?template=<id>` (examples.ts) and the e2e fixtures' `/@tpl<id>` (tests/e2e/
 * profile-fixtures.ts). Type imports only, and the contracts values are passed in: the web app
 * hands it `@tipme/contracts`, the e2e fixtures the contracts build, which Playwright loads at run
 * time (it can't load this folder's examples.ts, which imports the package by name).
 */
import type * as Contracts from '@tipme/contracts';
import type {
  LinkLabelId,
  SocialLink,
  StudioDocument,
  StudioTemplateId,
} from '@tipme/contracts';

/** What the builder reads from the contracts. */
export type TemplateCatalogue = Pick<
  typeof Contracts,
  'STUDIO_TEMPLATES' | 'LINK_LABELS' | 'TEMPLATE_COPY' | 'linkKey'
>;

/** A real link on each site a template label may sit on; a website is one page per label. */
const SITE_URL: Partial<Record<SocialLink['platform'], string>> = {
  spotify: 'https://open.spotify.com/artist/kemisings',
  applemusic: 'https://music.apple.com/ng/artist/kemi-sings/1234567890',
  audiomack: 'https://audiomack.com/kemisings',
  boomplay: 'https://www.boomplay.com/artists/1234567',
  soundcloud: 'https://soundcloud.com/kemisings',
  youtube: 'https://www.youtube.com/@kemisings',
  tiktok: 'https://www.tiktok.com/@kemisings',
  instagram: 'https://www.instagram.com/kemisings',
  facebook: 'https://facebook.com/kemisings',
  twitch: 'https://www.twitch.tv/kemisings',
  kick: 'https://kick.com/kemisings',
  linkedin: 'https://www.linkedin.com/in/kemisings',
  whatsapp: 'https://whatsapp.com/channel/0029VaKemiSings',
  telegram: 'https://t.me/kemisings',
  patreon: 'https://www.patreon.com/kemisings',
  substack: 'https://kemisings.substack.com',
  selar: 'https://selar.com/kemisings',
};

/**
 * A template page's links: each row's label on a real link on a site the label fits (labels with
 * the fewest sites choose first, each taking a site no other row has, where it can), the last row
 * featured, then X, an icon site, with no label.
 */
function templateLinks(
  c: TemplateCatalogue,
  suggested: readonly LinkLabelId[],
): SocialLink[] {
  const taken = new Set<SocialLink['platform']>();
  const siteOf = new Map<LinkLabelId, SocialLink['platform']>();
  for (const label of [...suggested].sort(
    (a, b) => c.LINK_LABELS[a].sites.length - c.LINK_LABELS[b].sites.length,
  )) {
    const sites = c.LINK_LABELS[label].sites;
    const site = sites.find((s) => !taken.has(s)) ?? sites[0]!;
    taken.add(site);
    siteOf.set(label, site);
  }
  return [
    ...suggested.map((label, i): SocialLink => {
      const platform = siteOf.get(label)!;
      const url =
        platform === 'website'
          ? `https://kemisings.com/${label}`
          : SITE_URL[platform];
      if (!url) throw new Error(`no test link for ${platform}`);
      return {
        platform,
        url,
        ...(i === suggested.length - 1 ? { featured: true } : {}),
      };
    }),
    { platform: 'x', url: 'https://x.com/kemisings' },
  ];
}

type Block = StudioDocument['blocks'][number];
type Part = Contracts.StudioTemplate['starter'][number];

/** A starter block filled with test words, three photos, two services or two shows. */
function filled(
  c: TemplateCatalogue,
  part: Part,
  n: number,
  photos: readonly [string, string, string],
): Block {
  // Ids are 8 lower-case letters and digits: "tpl", the kind's first two letters, a number.
  const id = `tpl${part.kind.slice(0, 2)}${String(n).padStart(3, '0')}`;
  switch (part.kind) {
    case 'text':
      return {
        id,
        kind: 'text',
        variant: part.variant ?? 'paragraph',
        text:
          part.variant === 'heading'
            ? part.hint
              ? c.TEMPLATE_COPY.hint[part.hint].replace(/^e\.g\. /, '')
              : 'Studio diary'
            : 'Eight songs, a four-piece band and a small room in Yaba. Tips pay for studio hours and the session players.',
      };
    case 'gallery':
      return {
        id,
        kind: 'gallery',
        images: photos.map((imageId, i) => ({
          imageId,
          alt: [
            'Rehearsal, warm stage light',
            'Vocal booth under blue light',
            'Morning session by the window',
          ][i]!,
        })),
      };
    case 'quote':
      return {
        id,
        kind: 'quote',
        text: 'The best night of live music I’ve had in Lagos this year.',
      };
    case 'services':
      return {
        id,
        kind: 'services',
        items: [
          {
            name: 'One-hour session',
            detail: 'Online or in Lagos',
            priceMinor: '2500000',
          },
          { name: 'Half-day workshop', priceMinor: '7500000', from: true },
        ],
      };
    case 'events':
      return {
        id,
        kind: 'events',
        items: [
          {
            date: '2030-03-14',
            time: '19:00',
            title: 'Live at Freedom Park',
            place: 'Lagos Island',
          },
          { date: '2030-04-02', title: 'Acoustic night', place: 'Yaba' },
        ],
      };
  }
}

/**
 * A template's test page: its style, accent and mode, "Your cover", its starter blocks filled
 * (`photos` for a gallery), and its links with every row labelled: the template's suggested rows,
 * or `rows` (labels from its list, the lab's `&rows=`). The Tip wording is the template's default.
 */
export function templatePage(
  c: TemplateCatalogue,
  id: StudioTemplateId,
  photos: readonly [string, string, string],
  rows: readonly LinkLabelId[] = c.STUDIO_TEMPLATES[id].suggestedRows,
): { document: StudioDocument; links: SocialLink[] } {
  const t = c.STUDIO_TEMPLATES[id];
  const links = templateLinks(c, rows);
  return {
    document: {
      v: 2,
      style: t.style,
      accent: t.accent,
      mode: t.mode,
      cover: 'yours',
      blocks: t.starter.map((part, i) => filled(c, part, i + 1, photos)),
      template: id,
      linkLabels: rows.map((label, i) => ({
        link: c.linkKey(links[i]!.url),
        label,
      })),
    },
    links,
  };
}
