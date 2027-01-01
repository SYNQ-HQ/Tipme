import type { MailContext } from './define.js';
import { escapeHtml as e } from './escape.js';
import { lines, type Block, type Letter, type Picture } from './layout.js';

// The poster letter (boards M0–M6, owner approved 16 Dec 2026), sent only while the
// dashboard_poster switch is on. Same words, blocks and plain text as today's letter; the heading
// moves onto a purple or black slab, set in sans; stats become stamps; the key is a pill, cream in
// dark mode. Email-safe: tables, inline styles, system fonts, no script.
const PAPER = '#F3F2EE';
const CARD = '#FFFEFA';
const INK = '#000000';
const MUTED = '#5D5A54';
const LINE = '#DDDAD3';
const NIGHT = '#141210';
const SLAB_INK = '#0B0B0B';
const BRAND = '#7A32F9';
const WHITE = '#FFFFFF';
// Dark mode (the letter's own prefers-color-scheme rules): paper and card turn night; slabs and
// stamps stay as they are, as scenes in the app.
const D_CARD = '#1E1C19';
const D_INK = PAPER;
const D_MUTED = '#B5B0A6';
const D_LINE = '#34312C';
const D_WELL = '#2A2723';
const D_EDGE = '#3A3631';

const SANS =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONEY = `Inter,${SANS}`;
const SUPPORT = 'support@usetipme.xyz';
const SAFETY = 'Your account’s safety';

const TONES = {
  purple: { bg: BRAND, line: '#EFE6FF', tag: WHITE },
  ink: { bg: SLAB_INK, line: '#C9C6C0', tag: '#B58CFF' },
} as const;

const LOGO_DARK = `.tm-logo{background:${NIGHT}!important;background-image:none!important}.tm-logo-light{display:none!important}.tm-logo-dark-wrap{display:block!important;max-height:none!important;overflow:visible!important}`;
const scoped = (scope: string, rules: string) =>
  rules.replace(/(^|\})\./g, `$1${scope} .`);

const STYLE = `<style>
:root{color-scheme:light dark;supported-color-schemes:light dark}
@media (max-width:480px){.tm-outer{padding:20px 8px 30px!important}.tm-slab{padding:26px 22px!important}.tm-slab-h{font-size:30px!important}.tm-amount{font-size:60px!important;margin-top:16px!important}.tm-code{font-size:28px!important}.tm-cell{height:60px!important;line-height:60px!important}.tm-card{padding:22px 20px!important}.tm-stamp{padding:12px!important}.tm-stamp-v{font-size:26px!important}}
@media (prefers-color-scheme: dark){.tm-paper{background:${NIGHT}!important}.tm-card{background:${D_CARD}!important;border-color:${D_LINE}!important}.tm-ink{color:${D_INK}!important}.tm-muted{color:${D_MUTED}!important}.tm-muted a{color:${D_MUTED}!important}.tm-rule{border-color:${D_LINE}!important}.tm-well{background:${D_WELL}!important;border-color:${D_EDGE}!important;color:${D_INK}!important}.tm-warn{background:#2E1D52!important;color:#EFE6FF!important}.tm-key{background:${PAPER}!important}.tm-key a{color:${NIGHT}!important}.tm-edge{border-color:${D_EDGE}!important}${LOGO_DARK}}
</style><style>
${scoped('[data-ogsc]', LOGO_DARK)}${scoped('[data-ogsb]', LOGO_DARK)}
</style>`;

const SHIELD = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-3px;margin-right:6px"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z"></path></svg>`;

const table = (inner: string, attrs = '') =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${attrs}>${inner}</table>`;

/** Six white cells on the slab. No whitespace between them, so copying gives one string. */
const slabCode = (code: string) =>
  `<!--code--><p class="tm-code" style="margin:22px 0 0;white-space:nowrap;font-family:${SANS};font-size:34px;font-weight:700;font-variant-numeric:tabular-nums;">${[
    ...code,
  ]
    .map(
      (digit) =>
        `<span class="tm-cell" style="display:inline-block;width:14%;margin:0 1%;height:68px;line-height:68px;background:${WHITE};color:${SLAB_INK};border-radius:14px;text-align:center;">${digit}</span>`,
    )
    .join('')}</p><!--/code-->`;

/** Phone sizes for the designed letters' own pieces, sent only with them. */
const DESIGNED_STYLE = `<style>
@media (max-width:480px){.tm-no-l{font-size:84px!important}.tm-no-m{font-size:62px!important}.tm-no-s{font-size:40px!important}.tm-h2{font-size:25px!important}}
</style>`;

/** A picture across the letter. Its words show, readable, where a mail app blocks pictures. */
const picture = (
  it: Picture,
  ctx: MailContext,
  ink: string,
  radius: string,
) => {
  const at = (path: string) => e(new URL(path, ctx.webOrigin).toString());
  const img = `<img class="tm-pic" src="${at(it.path)}" width="600" height="${Math.round((600 * it.height) / it.width)}" alt="${e(it.alt)}" border="0" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;border-radius:${radius};font-family:${SANS};font-size:15px;line-height:1.5;color:${ink};">`;
  // Gmail drops the <picture> and keeps the <img>.
  return it.still
    ? `<picture><source media="(prefers-reduced-motion: reduce)" srcset="${at(it.still)}">${img}</picture>`
    : img;
};

/** The black card and the picture: rows of their own, between the white cards. Null for the rest. */
function band(block: Block, ctx: MailContext): string | null {
  if (block.kind === 'picture')
    return `<tr><td style="padding-top:12px;">${table(`<tr><td class="tm-edge" bgcolor="${SLAB_INK}" style="background:${SLAB_INK};border:1px solid ${SLAB_INK};border-radius:28px;overflow:hidden;">${picture(block, ctx, WHITE, '27px')}</td></tr>`)}</td></tr>`;
  if (block.kind !== 'card') return null;
  // Smaller for a longer text, so it stays inside a phone.
  const [size, px] =
    block.value.length <= 6
      ? ['l', 112]
      : block.value.length <= 8
        ? ['m', 88]
        : ['s', 52];
  return `<tr><td style="padding-top:12px;">${table(`<tr><td class="tm-edge" bgcolor="${SLAB_INK}" style="background:${SLAB_INK};border:1px solid ${SLAB_INK};border-radius:28px;padding:28px 30px;font-family:${SANS};font-size:16px;line-height:1.5;color:${WHITE};word-break:break-word;">${block.label ? `<div style="font-weight:600;">${e(block.label)}</div>` : ''}<div class="tm-no-${size}" style="font-family:${MONEY};font-size:${px}px;font-weight:700;letter-spacing:-0.06em;line-height:1;color:#B58CFF;">${e(block.value)}</div>${block.text ? `<div style="margin-top:8px;">${e(block.text)}</div>` : ''}</td></tr>`)}</td></tr>`;
}

/** The blocks whose look changes on the poster letter; null keeps today's block. */
function posterBlock(block: Block): [string, number] | null {
  switch (block.kind) {
    case 'heading':
      return [
        `<h2 class="tm-ink tm-h2" style="margin:0;font-family:${SANS};font-size:27px;font-weight:600;letter-spacing:-0.03em;line-height:1.12;color:${INK};">${e(block.text)}</h2>`,
        24,
      ];
    case 'button':
      return [
        table(
          `<tr><td class="tm-key" bgcolor="${INK}" align="center" style="background:${INK};border-radius:999px;"><a href="${e(block.href)}" style="display:block;padding:0 16px;line-height:56px;font-family:${SANS};font-size:16px;font-weight:700;color:${WHITE};text-decoration:none;border-radius:999px;">${e(block.label)}</a></td></tr>`,
        ),
        24,
      ];
    case 'alarm':
      return [
        table(
          `<tr><td class="tm-edge" bgcolor="${SLAB_INK}" style="background:${SLAB_INK};border:1px solid ${SLAB_INK};border-radius:14px;padding:16px 18px;color:${WHITE};font-size:15px;line-height:1.5;"><strong style="display:block;margin-bottom:4px;">${e(block.title)}</strong> ${e(block.text)}</td></tr>`,
        ),
        18,
      ];
    case 'stats': {
      // Black and white stamps, flat (rotation is not safe in mail clients).
      const n = block.items.length;
      const cells = block.items
        .map((item, i) => {
          const black = i % 2 === 0;
          return `<td class="tm-stamp${black ? ' tm-edge' : ''}" bgcolor="${black ? SLAB_INK : WHITE}" width="${Math.floor((100 - 4 * (n - 1)) / n)}%" style="background:${black ? SLAB_INK : WHITE};border:1px solid ${SLAB_INK};border-radius:20px;padding:16px 18px;vertical-align:top;font-family:${SANS};"><div class="tm-stamp-v" style="font-family:${MONEY};font-size:32px;font-weight:700;letter-spacing:-0.03em;font-variant-numeric:tabular-nums;line-height:1.1;color:${black ? WHITE : SLAB_INK};">${e(item.value)}</div><div style="margin-top:3px;font-size:13px;font-weight:700;color:${black ? '#D9D6D0' : '#45423D'};">${e(item.label)}</div></td>`;
        })
        .join(
          '<td width="4%" style="width:4%;font-size:0;line-height:0;">&nbsp;</td>',
        );
      return [table(`<tr>${cells}</tr>`), 20];
    }
    default:
      return null;
  }
}

/**
 * The poster letter's HTML. `classic` renders a block as today's letter does, for the blocks the
 * boards keep; `logo` is today's header row. The plain text is today's, made by the caller.
 */
export function posterHtml(
  input: Letter,
  ctx: MailContext,
  parts: {
    preheader: string;
    logo: string;
    classic: (block: Block) => [string, number];
  },
): string {
  const tone = TONES[input.tone];
  const blocks = [...input.blocks];
  // The opening sentence becomes the slab's line, unless the letter has its own line, keeps it in
  // the card (the invitations) or it ends in a colon (it leads into the block after it); a
  // six-digit code then goes onto the slab too.
  let line = input.slab?.line;
  if (line === undefined && input.poster?.lead !== 'card') {
    const first = blocks[0];
    if (first?.kind === 'text' && !first.text.trimEnd().endsWith(':')) {
      line = first.text;
      blocks.shift();
    }
  }
  const head = blocks[0];
  const code =
    head?.kind === 'code' && /^\d{6}$/.test(head.code) ? head.code : null;
  if (code !== null) blocks.shift();
  const amount = input.slab?.amount ?? input.poster?.amount;

  const tagText =
    input.tag === 'safety' ? `${SHIELD}${SAFETY}` : (input.poster?.tag ?? null);
  const tag =
    tagText === null
      ? ''
      : `<p class="tm-tag" style="margin:0 0 16px;font-size:13px;font-weight:800;color:${tone.tag};">${input.tag === 'safety' ? tagText : e(tagText)}</p>`;
  const ink = input.tone === 'ink';
  // Under a picture the slab's top is square, and a long name wraps rather than widening the email.
  const designed = input.look === 'poster';
  const wrap = designed ? 'word-break:break-word;' : '';
  const corners = input.picture ? '0 0 28px 28px' : '28px';
  const top = input.picture
    ? `<tr><td bgcolor="${tone.bg}" style="background:${tone.bg};border-radius:28px 28px 0 0;">${picture(input.picture, ctx, WHITE, '28px 28px 0 0')}</td></tr>`
    : '';
  const slab = `${top}<tr><td class="tm-slab${ink ? ' tm-edge' : ''}" bgcolor="${tone.bg}" style="background:${tone.bg};border-radius:${corners};padding:34px 34px 32px;font-family:${SANS};color:${WHITE};${ink ? `border:1px solid ${SLAB_INK};` : ''}">${tag}<h1 class="tm-slab-h" style="margin:0;font-family:${SANS};font-size:38px;font-weight:500;letter-spacing:-0.035em;line-height:1.06;color:${WHITE};${wrap}">${lines(input.heading)}</h1>${amount === undefined ? '' : `<p class="tm-amount" style="margin:20px 0 0;font-family:${MONEY};font-size:88px;font-weight:600;letter-spacing:-0.06em;line-height:0.9;font-variant-numeric:tabular-nums;color:${WHITE};">${e(amount)}</p>`}${code === null ? '' : slabCode(code)}${line === undefined ? '' : `<p style="margin:14px 0 0;font-size:16px;line-height:1.5;font-weight:500;color:${tone.line};">${lines(line)}</p>`}</td></tr>`;

  // One white card; a band closes it and the blocks after open another.
  const whiteCard = (inside: Block[]) => {
    const rows = inside
      .map((block, i) => {
        const [html, gap] = posterBlock(block) ?? parts.classic(block);
        // A section's first words sit close under its heading.
        const above = inside[i - 1]?.kind === 'heading' ? 10 : gap;
        return `<tr><td style="padding-top:${i === 0 ? 0 : above}px;font-family:${SANS};">${html}</td></tr>`;
      })
      .join('');
    return rows
      ? `<tr><td style="padding-top:12px;">${table(`<tr><td class="tm-card" bgcolor="${CARD}" style="background:${CARD};border:1px solid ${LINE};border-radius:24px;padding:28px;font-family:${SANS};color:${INK};${wrap}">${table(rows)}</td></tr>`)}</td></tr>`
      : '';
  };
  let card = '';
  let open: Block[] = [];
  for (const block of blocks) {
    const row = band(block, ctx);
    if (row === null) open.push(block);
    else {
      card += whiteCard(open) + row;
      open = [];
    }
  }
  card += whiteCard(open);

  const settings = ctx.unsubscribeUrl
    ? ` <a href="${e(ctx.unsubscribeUrl)}" style="color:${MUTED};">${e(input.settings ?? 'Email settings')}</a>.`
    : '';
  const footer = `<tr><td style="padding:30px 4px 0;">${table(`<tr><td class="tm-muted tm-rule" style="padding-top:18px;border-top:1px solid ${LINE};font-family:${SANS};font-size:13px;line-height:1.6;color:${MUTED};">${e(input.reason)}${settings} Questions? <a href="mailto:${SUPPORT}" style="color:${MUTED};">${SUPPORT}</a></td></tr>`)}</td></tr>`;

  const filler = '&#847;&zwnj;&nbsp;'.repeat(40);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${e(input.subject)}</title>${STYLE}${designed ? DESIGNED_STYLE : ''}</head><body class="tm-paper" style="margin:0;padding:0;background:${PAPER};"><div data-preheader style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:${PAPER};">${e(parts.preheader)}${filler}</div>${table(`<tr><td class="tm-outer" align="center" style="padding:28px 12px 36px;">${table(`${parts.logo}${slab}${card}${footer}`, ' style="max-width:600px;"')}</td></tr>`, ` class="tm-paper" bgcolor="${PAPER}" style="background:${PAPER};"`)}</body></html>`;
}
