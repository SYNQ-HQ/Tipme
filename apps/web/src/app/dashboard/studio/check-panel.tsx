'use client';
import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import type {
  StudioCheckResult,
  StudioDocument,
  StudioImage,
  StudioIssue,
} from '@tipme/contracts';
import { Button } from '@tipme/ui';
import type {
  PreviewSpot,
  SpotFound,
} from '../../studio-preview/preview-message';
import { Thumb } from './block-forms';
import { numberFindings, showWords, type NumberedFinding } from './check-spots';
import {
  fixesInput,
  fixesLinks,
  fixesNow,
  passingWords,
} from './studio-editor-model';

/**
 * The design check (the Check tab): what must be fixed before publishing, each with its fixes; the
 * page's notices; and what passes. Page-level issues (a Pro style or the photo accent on Free,
 * `at.row` 'style' or 'accent') are listed like any other; "Choose a free style" opens the style
 * cards, "See Pro" is a link. The same check runs on our servers, and their answer replaces this
 * one after every save.
 *
 * A finding that points at a spot on the page (a block, a gallery photo, the cover, the name)
 * carries a number, the photo it is about, and "Show me", which scrolls the preview to the spot
 * the preview marks with the same number (design 2026-12-01-studio-check-spots). On a phone the
 * Check tab shows the small preview itself (`preview`), as the Style tab does.
 */
export function CheckPanel({
  id,
  check,
  draft,
  images,
  onFix,
  onInput,
  onShow,
  onCoverPicker,
  shown,
  readOnly,
  preview,
}: {
  id: string;
  check: StudioCheckResult;
  draft: StudioDocument;
  images: StudioImage[];
  onFix(issue: StudioIssue, fixId: string): void;
  /** A fix that needs the person's input: the style cards, or the block's form at the field. */
  onInput(issue: StudioIssue, fixId: string): void;
  /** "Show me": the preview scrolls to the spot. */
  onShow(spot: PreviewSpot): void;
  /**
   * "Show me" on the cover-photo notice: opens the Style tab's cover picker, where the photo is
   * added (spec 2026-12-07-studio-cover-upload §4.4). Without it, the preview's spot as usual.
   */
  onCoverPicker?(): void;
  /** The preview's answer to the last "Show me" (a new `round` each answer). */
  shown?: { n: number; found: SpotFound; round: number } | null;
  readOnly: boolean;
  preview?: ReactNode;
}) {
  const summary = useRef<HTMLParagraphElement>(null);
  // The status line: the last fix done, or the preview's answer to the last "Show me", whichever
  // came last. A spot the page doesn't draw yet is said on screen too.
  const [said, setSaid] = useState(() => ({
    text: shown ? showWords(shown.n, shown.found) : '',
    notYet: shown?.found === 'none',
    round: shown?.round ?? 0,
  }));
  if (shown && shown.round !== said.round)
    setSaid({
      text: showWords(shown.n, shown.found),
      notYet: shown.found === 'none',
      round: shown.round,
    });
  const count = check.issues.length;
  const passing = passingWords(check);
  const numbered = numberFindings(check, draft);
  const spot = (found: NumberedFinding | null) =>
    found && (
      <span className="pst-issue__spot">
        {found.thumb && <Thumb imageId={found.thumb} images={images} />}
        <span className="pst-spot-n" aria-hidden="true">
          {found.n}
        </span>
      </span>
    );
  const showMe = (found: NumberedFinding | null, coverPhoto = false) => {
    if (!found) return null;
    if (!(coverPhoto && onCoverPicker))
      return (
        <Button
          variant="quiet"
          className="pst-show-me"
          aria-label={`Show me spot ${found.n} on the preview`}
          onClick={() => onShow(found.spot)}
        >
          Show me
        </Button>
      );
    // Read-only, the cover picker can't be reached: no "Show me" for the cover photo (final
    // review M-e).
    if (readOnly) return null;
    return (
      <Button
        variant="quiet"
        className="pst-show-me"
        aria-label="Show me where to add a cover photo"
        onClick={onCoverPicker}
      >
        Show me
      </Button>
    );
  };
  const apply = (issue: StudioIssue, fixId: string, label: string) => {
    onFix(issue, fixId);
    setSaid((last) => ({
      ...last,
      text: `Done: ${label.toLowerCase()}.`,
      notYet: false,
    }));
    // The issue and its buttons are gone: the next thing to read is the count.
    summary.current?.focus();
  };
  return (
    <section className="pst-check" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="pst-section__title">
        Design check
      </h2>
      <p className="pst-note">
        Runs on every change and again before publishing. The same check runs on
        our servers, so a page can’t skip it.
      </p>
      <p
        ref={summary}
        tabIndex={-1}
        className="pst-check__count"
        data-clear={count === 0 ? '' : undefined}
      >
        {count === 0
          ? 'Every check passes'
          : `${count} to fix before publishing`}
      </p>
      <p
        className={said.notYet ? 'pst-note pst-spot-status' : 'sr-only'}
        role="status"
      >
        {said.text}
      </p>
      {numbered.spots.length > 0 && preview}
      {count > 0 && (
        <ul className="pst-issues">
          {check.issues.map((issue, k) => (
            <li
              key={`${issue.rule}:${issue.at.row}:${issue.at.block ?? ''}`}
              className="pst-issue"
              data-rule={issue.rule}
              data-spot={numbered.issues[k]?.n}
            >
              {spot(numbered.issues[k] ?? null)}
              <b>{issue.message}</b>
              {issue.detail && <p>{issue.detail}</p>}
              {(issue.fixes.length > 0 || numbered.issues[k]) && (
                <div className="pst-issue__fixes">
                  {fixesNow(issue).map((f) => (
                    <Button
                      key={f.id}
                      variant="secondary"
                      disabled={readOnly}
                      onClick={() => apply(issue, f.id, f.label)}
                    >
                      {f.label}
                    </Button>
                  ))}
                  {fixesInput(issue).map((f) => (
                    <Button
                      key={f.id}
                      variant="quiet"
                      disabled={readOnly}
                      onClick={() => onInput(issue, f.id)}
                    >
                      {f.label}
                    </Button>
                  ))}
                  {fixesLinks(issue).map((f) => (
                    <Link
                      key={f.id}
                      className="tm-button tm-button--quiet"
                      href="/pro"
                    >
                      {f.label}
                    </Link>
                  ))}
                  {showMe(numbered.issues[k] ?? null)}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {check.notices.length > 0 && (
        <>
          <h3 className="pst-label">Good to know</h3>
          <ul className="pst-fixed">
            {check.notices.map((notice, k) => {
              const found = numbered.notices[k] ?? null;
              return (
                <li
                  key={notice.message}
                  data-spot={found?.n}
                  className={found ? 'pst-notice-spot' : undefined}
                >
                  {spot(found)}
                  <span>{notice.message}</span>
                  {showMe(found, notice.rule === 'cover-photo')}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {passing.length > 0 && (
        <>
          <h3 className="pst-label">Passing</h3>
          <ul className="pst-passing">
            {passing.map((words) => (
              <li key={words}>
                <span>{words}</span>
                <span>Pass</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
