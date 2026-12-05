/**
 * Page templates in the editor (templates design 2026-11-28 §9, §10.1; plan Task 7): applying,
 * changing and removing a template, choosing its wording, and what the Link rows section lists.
 * Plain TypeScript with no `@/` imports, so its unit test runs in Node
 * (test/studio-templates-model.test.mjs).
 *
 * Owner decision 4: nothing here moves, deletes or rewrites the person's photo, cover photo, name,
 * bio, links or blocks. A template changes the look (style, accent, mode, cover type) and the three
 * template fields, and every word is an id from the template's lists, never typed text.
 */
import {
  LINK_LABELS,
  SOCIAL_PLATFORMS,
  STUDIO_STYLES,
  STUDIO_TEMPLATES,
  STUDIO_TEMPLATE_IDS,
  TEMPLATE_COPY,
  detectPlatform,
  isClassicDefault,
  labelOptions,
  linkKey,
  withoutTemplateFields,
  type LinkLabelId,
  type SocialLink,
  type SocialPlatform,
  type StudioDocument,
  type StudioLinkLabel,
  type StudioMode,
  type StudioStyleId,
  type StudioTemplate,
  type StudioTemplateId,
  type TipLabelId,
  tipWords,
} from '@tipme/contracts';
// The public Tip's own words, so the picker shows what the page draws (final review I-1).
import { skinTipLabel } from '../../../components/tip-skin-label.ts';

/** The editor's own template words (ruling P-17: here, as `STARTER_TITLE` is in starter-layout). */
const appliedSaid = (name: string) => `${name} applied.`;
const UNDO_WORD = 'Undo';

export const TEMPLATE_UI = {
  heading: 'Start from a template',
  none: 'No template',
  keeps: 'Your photo, bio, links and blocks stay as they are.',
  tipHeading: 'Tip button wording',
  rowsHeading: 'Link rows',
  ownWords: "The site's own words",
  addLink: 'Add link',
  /** The status line's sentence and its button's word, kept apart so neither is cut from the other. */
  appliedSaid,
  undo: UNDO_WORD,
  applied: (name: string): string => `${appliedSaid(name)} ${UNDO_WORD}`,
  dropped: (n: number) =>
    n === 1
      ? "1 link label goes back to the site's own words."
      : `${n} link labels go back to the site's own words.`,
  hidden: (name: string, style: string) =>
    `Your ${name} wording shows when you use ${style}.`,
  selectName: (site: string) => `Words for your ${site} link`,
  use: (label: string) => `Use '${label}'`,
  addYourLink: (label: string) => `${label}: add your link`,
  changed: (site: string) =>
    `Your link to ${site} changed. Choose its label again.`,
  starter: (name: string) => `Add the ${name} blocks`,
  confirmTitle: (name: string) => `Use the ${name} template?`,
  confirmYes: 'Use template',
  confirmNo: 'Not now',
  /** Setup's done screen (§10.2): the offer's heading, and the way past it. */
  setupHeading: 'What best describes you?',
  skip: 'Skip',
} as const;

const siteName = (platform: SocialPlatform) => SOCIAL_PLATFORMS[platform].label;

/**
 * The amount each Tip wording is previewed with (§10.1 "each previewed with an example amount"):
 * ₦2,000 in kobo, the amount the page's Tip starts on.
 */
export const EXAMPLE_TIP_MINOR = 200_000;

/** A template card (§10.1): the name, the one line, and the look its miniature is drawn in. */
export interface TemplateCard {
  id: StudioTemplateId;
  name: string;
  description: string;
  style: StudioStyleId;
  accent: StudioTemplate['accent'];
  mode: Exclude<StudioMode, 'auto'>;
}

/** The six cards, in catalogue order ("No template" comes before them, drawn by the section). */
export const templateCards = (): TemplateCard[] =>
  STUDIO_TEMPLATE_IDS.map((id) => {
    const template = STUDIO_TEMPLATES[id];
    return {
      id,
      name: TEMPLATE_COPY.name[id],
      description: TEMPLATE_COPY.describe[id],
      style: template.style,
      accent: template.accent,
      // Every template sets light or dark (§9.1); `auto` would follow the visitor, not a preset.
      mode:
        template.mode === 'auto'
          ? STUDIO_STYLES[template.style].naturalMode
          : template.mode,
    };
  });

/**
 * The template the page shows: the draft's template while the draft is in that template's style
 * (§7.4). On another style the fields stay stored and hidden, and so do the editor's pickers.
 */
export function shownTemplate(doc: StudioDocument): StudioTemplate | null {
  const template = doc.template ? STUDIO_TEMPLATES[doc.template] : undefined;
  return template && template.style === doc.style ? template : null;
}

/** §9.3: "Your Musician wording shows when you use Creator.", while the template is hidden. */
export function hiddenTemplateLine(doc: StudioDocument): string | null {
  const template = doc.template ? STUDIO_TEMPLATES[doc.template] : undefined;
  if (!template || template.style === doc.style) return null;
  return TEMPLATE_UI.hidden(
    TEMPLATE_COPY.name[template.id],
    STUDIO_STYLES[template.style].name,
  );
}

/** Whether the document has none of the three template fields (absent and null alike). */
export const hasNoTemplate = (doc: StudioDocument) =>
  doc.template == null &&
  doc.tipLabel == null &&
  (doc.linkLabels ?? []).length === 0;

/**
 * The Tip wording choices (§10.1): each of the template's tip labels as the page's Tip draws it at
 * the example amount, and which is chosen (null stored = the first). The words come from the skin
 * itself (`skinTipLabel`), so the picker can't disagree with the page (final review I-1): Creator's
 * chosen line (line 2 and the amount sit under it), Professional's "label · amount" when it fits
 * the pill, else the label alone (ruling T4-d).
 */
export function tipChoices(
  doc: StudioDocument,
): { value: TipLabelId; text: string; chosen: boolean }[] {
  const template = shownTemplate(doc);
  if (!template) return [];
  const chosen =
    doc.tipLabel && template.tipLabels.includes(doc.tipLabel)
      ? doc.tipLabel
      : template.tipLabels[0];
  return template.tipLabels.map((value) => ({
    value,
    text: tipChoiceText(template.style, value),
    chosen: value === chosen,
  }));
}

function tipChoiceText(
  style: StudioTemplate['style'],
  value: TipLabelId,
): string {
  const drawn = skinTipLabel(style, EXAMPLE_TIP_MINOR, tipWords(value));
  return drawn?.lines?.[0] ?? drawn?.text ?? TEMPLATE_COPY.tip[value].line;
}

/** The document with these row labels; an empty list leaves the field out (absent, not []). */
function withLabels(
  doc: StudioDocument,
  labels: StudioLinkLabel[],
): StudioDocument {
  const out = { ...doc };
  if (labels.length) out.linkLabels = labels;
  else delete out.linkLabels;
  return out;
}

const templateOf = (doc: StudioDocument): StudioTemplate | null =>
  doc.template ? (STUDIO_TEMPLATES[doc.template] ?? null) : null;

/**
 * §9.1, §9.3: one step. Sets the template's style, accent and mode, Your cover, the template and
 * the default wording (null). Row labels the new template doesn't offer are dropped and counted;
 * no new label is stored (§9.2). Blocks are untouched.
 */
export function applyTemplate(
  doc: StudioDocument,
  id: StudioTemplateId,
): { doc: StudioDocument; dropped: number } {
  const template = STUDIO_TEMPLATES[id];
  const before = doc.linkLabels ?? [];
  const kept = before.filter((entry) =>
    template.linkLabels.includes(entry.label),
  );
  return {
    doc: withLabels(
      {
        ...doc,
        style: template.style,
        accent: template.accent,
        mode: template.mode,
        cover: 'yours',
        template: id,
        tipLabel: null,
      },
      kept,
    ),
    dropped: before.length - kept.length,
  };
}

/** §9.3 "No template": the three fields go; the style, accent, mode and cover stay. */
export const clearTemplate = (doc: StudioDocument): StudioDocument =>
  withoutTemplateFields(doc);

/** The Tip wording; the template's first (its default) is stored as null. */
export function withTipLabel(
  doc: StudioDocument,
  label: TipLabelId,
): StudioDocument {
  const first = templateOf(doc)?.tipLabels[0];
  return { ...doc, tipLabel: label === first ? null : label };
}

/** A link's row words, keyed by `linkKey(url)`; null goes back to the site's own words. */
export function withLinkLabel(
  doc: StudioDocument,
  url: string,
  label: LinkLabelId | null,
): StudioDocument {
  const link = linkKey(url);
  const labels = (doc.linkLabels ?? []).filter((entry) => entry.link !== link);
  return withLabels(doc, label ? [...labels, { link, label }] : labels);
}

export interface LinkRowChoice {
  url: string;
  platform: SocialPlatform;
  /** The select's accessible name: "Words for your Spotify link". */
  selectName: string;
  /** "The site's own words" (null), then the template's labels that fit the site (ruling P-8). */
  options: { value: LinkLabelId | null; text: string }[];
  chosen: LinkLabelId | null;
  /** The one-tap "Use '…'" (§9.2), only while the row has no label. */
  suggestion: LinkLabelId | null;
}

/** The featured link first, then the rest in saved order: the order the page's rows follow. */
const inPageOrder = (links: readonly SocialLink[]) => {
  const featured = links.filter((link) => link.featured);
  return [...featured, ...links.filter((link) => !link.featured)];
};

/**
 * §10.1 "Link rows": each link a template label fits, in page order, with its select. A link no
 * label fits (an adult site, say) has no row. Suggestions (builder's call): each unlabelled row
 * gets one label no other link has chosen or been offered, preferring a label made for that site
 * alone ("Listen on Spotify" over "Stream my new song"), so one label is never offered twice.
 */
export function linkRowChoices(
  doc: StudioDocument,
  links: readonly SocialLink[],
): LinkRowChoice[] {
  const template = doc.template;
  if (!templateOf(doc) || !template) return [];
  const stored = new Map(
    (doc.linkLabels ?? []).map((entry) => [entry.link, entry.label]),
  );
  const taken = new Set<LinkLabelId>();
  const rows: LinkRowChoice[] = [];
  for (const link of inPageOrder(links)) {
    const fits = labelOptions(template, link.platform);
    if (!fits.length) continue;
    const label = stored.get(linkKey(link.url));
    const chosen = label && fits.includes(label) ? label : null;
    if (chosen) taken.add(chosen);
    rows.push({
      url: link.url,
      platform: link.platform,
      selectName: TEMPLATE_UI.selectName(siteName(link.platform)),
      options: [
        { value: null, text: TEMPLATE_UI.ownWords },
        ...fits.map((id) => ({ value: id, text: TEMPLATE_COPY.link[id] })),
      ],
      chosen,
      suggestion: null,
    });
  }
  for (const row of rows) {
    if (row.chosen) continue;
    const free = labelOptions(template, row.platform).filter(
      (id) => !taken.has(id),
    );
    const own = free.find((id) => LINK_LABELS[id].sites.length === 1);
    row.suggestion = own ?? free[0] ?? null;
    if (row.suggestion) taken.add(row.suggestion);
  }
  return rows;
}

/**
 * §9.2 "Suggested rows": the template's suggested labels no link holds yet, in order, each shown
 * as "{label}: add your link". A label is held once a link has chosen it or is offered it as its
 * one-tap suggestion. Never stored, never on the public page.
 */
export function suggestedEmptyRows(
  doc: StudioDocument,
  links: readonly SocialLink[],
): LinkLabelId[] {
  const template = templateOf(doc);
  if (!template) return [];
  const held = new Set(
    linkRowChoices(doc, links).flatMap((row) =>
      row.chosen ? [row.chosen] : row.suggestion ? [row.suggestion] : [],
    ),
  );
  return template.suggestedRows.filter((id) => !held.has(id));
}

/** Stored labels whose link key matches no link (ruling T9). */
function staleEntries(doc: StudioDocument, links: readonly SocialLink[]) {
  const keys = new Set(links.map((link) => linkKey(link.url)));
  return (doc.linkLabels ?? []).filter((entry) => !keys.has(entry.link));
}

/**
 * Ruling T9 (§8.2): a stale label whose site still has a link with no label means the link
 * changed, so the editor says "Your link to {Site} changed. Choose its label again."; a removed
 * link's label goes silently.
 */
export function staleLabelNotices(
  doc: StudioDocument,
  links: readonly SocialLink[],
): string[] {
  const labelled = new Set((doc.linkLabels ?? []).map((entry) => entry.link));
  const unlabelledSites = new Set(
    links
      .filter((link) => !labelled.has(linkKey(link.url)))
      .map((link) => link.platform),
  );
  return staleEntries(doc, links).flatMap((entry) => {
    const site = detectPlatform(entry.link);
    return site && unlabelledSites.has(site)
      ? [TEMPLATE_UI.changed(siteName(site))]
      : [];
  });
}

/**
 * The Templates section's notice on opening (ruling T9): the changed links, said only where the
 * person can choose a label again, which is where the pickers show: Pro, with the template on its
 * own style (`template-section.tsx`). On Free the label stays stored and nothing asks for it
 * (final review M-3).
 */
export function openingNotice(
  doc: StudioDocument,
  links: readonly SocialLink[],
  plan: 'pro' | 'free',
): string | null {
  if (plan !== 'pro' || shownTemplate(doc) === null) return null;
  return staleLabelNotices(doc, links).join(' ') || null;
}

/**
 * Ruling T9: the draft without stale labels, for the next Pro save. The same object when nothing
 * is stale, so it makes no save and no undo step.
 */
export function withoutStaleLabels(
  doc: StudioDocument,
  links: readonly SocialLink[],
): StudioDocument {
  const stale = staleEntries(doc, links);
  if (!stale.length) return doc;
  return withLabels(
    doc,
    (doc.linkLabels ?? []).filter((entry) => !stale.includes(entry)),
  );
}

/**
 * The draft a change is described against and undone to (final review M-2). On Pro the change's
 * save drops labels whose link changed (ruling T9); that drop isn't the person's change, so it must
 * not name the step ("link words changed" instead of "accent changed to Blue"). Free never drops
 * them, so its base is as it was.
 */
export function undoBase(
  base: StudioDocument,
  plan: 'pro' | 'free',
  links: readonly SocialLink[],
): StudioDocument {
  return plan === 'pro' ? withoutStaleLabels(base, links) : base;
}

/** Where setup's offer goes (§10.2): the editor, told which template was chosen. Nothing is stored. */
export const templateHref = (id: StudioTemplateId) =>
  `/dashboard/studio?template=${id}`;

/**
 * The editor's `?template=` (§10.2): a phase-1 catalogue id, else null. A business or giving id
 * (`church`, `restaurant`), a name, or anything else opens the editor as usual (Review Focus 4).
 */
export function templateFromQuery(
  value: string | null,
): StudioTemplateId | null {
  return (STUDIO_TEMPLATE_IDS as readonly string[]).includes(value ?? '')
    ? (value as StudioTemplateId)
    : null;
}

/**
 * Ruling T10 (§10.2 "no silent change"): a template from setup applies straight away only on a new
 * empty page: the default Classic draft, with no template fields and nothing published. Any other
 * page asks first ("Use the Musician template?"), and nothing changes until the person says yes.
 */
export function templateEntry(
  draft: StudioDocument,
  published: StudioDocument | null,
): 'apply' | 'confirm' {
  return published === null && isClassicDefault(draft) && hasNoTemplate(draft)
    ? 'apply'
    : 'confirm';
}
