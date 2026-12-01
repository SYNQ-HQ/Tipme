/**
 * The design check shows each finding's spot (design 2026-12-01-studio-check-spots): the findings
 * that point at a spot on the page, numbered 1, 2, … in the order the Check tab lists them (issues,
 * then notices), with the photo a card shows. Plain TypeScript, so its unit test runs in Node
 * (test/studio-check-spots.test.mjs).
 */
import type {
  StudioCheckResult,
  StudioDocument,
  StudioIssue,
  StudioNotice,
} from '@tipme/contracts';
import type { PreviewSpot } from '../../studio-preview/preview-message';

export interface NumberedFinding {
  n: number;
  spot: PreviewSpot;
  /** The image id of the photo the card shows: the exact gallery photo, or the photo block's. */
  thumb?: string;
}

export interface NumberedCheck {
  /** One per issue, in order; null for a finding about the whole page. */
  issues: (NumberedFinding | null)[];
  notices: (NumberedFinding | null)[];
  spots: PreviewSpot[];
}

/** The issue's spot and photo, or null: a page-wide issue, or a block the draft no longer has. */
function issueSpot(
  issue: StudioIssue,
  doc: StudioDocument,
): { spot: Omit<PreviewSpot, 'n'>; thumb?: string } | null {
  const { block: id, image } = issue.at;
  if (!id) return null;
  const block = doc.blocks.find((b) => b.id === id);
  if (!block) return null;
  if (block.kind === 'photo')
    return { spot: { block: id }, thumb: block.imageId };
  if (block.kind === 'gallery') {
    // A photo the gallery no longer holds points at the gallery.
    const named = image && block.images.some((i) => i.imageId === image);
    const thumb = named ? image : block.images[0]?.imageId;
    return {
      spot: named ? { block: id, image } : { block: id },
      ...(thumb ? { thumb } : {}),
    };
  }
  return { spot: { block: id } };
}

const noticeSpot = (notice: StudioNotice) =>
  notice.spot ? { spot: { area: notice.spot } } : null;

export function numberFindings(
  check: StudioCheckResult,
  doc: StudioDocument,
): NumberedCheck {
  let n = 0;
  const spots: PreviewSpot[] = [];
  const number = (
    found: { spot: Omit<PreviewSpot, 'n'>; thumb?: string } | null,
  ): NumberedFinding | null => {
    if (!found) return null;
    n += 1;
    const spot = { n, ...found.spot };
    spots.push(spot);
    return { n, spot, ...(found.thumb ? { thumb: found.thumb } : {}) };
  };
  const issues = check.issues.map((i) => number(issueSpot(i, doc)));
  const notices = check.notices.map((x) => number(noticeSpot(x)));
  return { issues, notices, spots };
}

/**
 * What the panel says after "Show me" (its status line): the spot shown, or that the page doesn't
 * draw it yet (a photo whose file the preview hasn't got, say). A gallery photo the preview
 * doesn't draw is shown by its block, which still counts as shown.
 */
export function showWords(n: number, found: 'spot' | 'block' | 'none'): string {
  return found === 'none'
    ? `Spot ${n} isn’t on your page yet, so the preview can’t show it.`
    : `Spot ${n} shown on the preview.`;
}
