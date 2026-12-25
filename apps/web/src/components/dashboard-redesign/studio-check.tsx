'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import type { StudioIssue } from '@tipme/contracts';
import { Thumb } from '@/app/dashboard/studio/block-forms';
import {
  numberFindings,
  showWords,
  type NumberedFinding,
} from '@/app/dashboard/studio/check-spots';
import {
  fixesInput,
  fixesLinks,
  fixesNow,
  passingWords,
} from '@/app/dashboard/studio/studio-editor-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { PRO } from '@/lib/dashboard-nav';
import { passingLine } from '@/lib/redesign-studio';

type OnInput = (issue: StudioIssue, fixId: string) => void;

/** One finding's buttons: what fixes it at once, what needs the person, and the way to Pro. */
export function Fixes({
  issue,
  onNow,
  onInput,
}: {
  issue: StudioIssue;
  onNow: (fixId: string, label: string) => void;
  onInput: OnInput;
}) {
  return (
    <>
      {fixesNow(issue).map((f) => (
        <button
          key={f.id}
          type="button"
          className="dr-btn dr-btn--black dr-btn--small"
          onClick={() => onNow(f.id, f.label)}
        >
          {f.label}
        </button>
      ))}
      {fixesInput(issue).map((f, i) => (
        <button
          key={f.id}
          type="button"
          className={`dr-btn dr-btn--small ${
            i === 0 && fixesNow(issue).length === 0
              ? 'dr-btn--black'
              : 'dr-btn--quiet'
          }`}
          onClick={() => onInput(issue, f.id)}
        >
          {f.label}
        </button>
      ))}
      {fixesLinks(issue).map((f) => (
        <Link
          key={f.id}
          className="dr-btn dr-btn--quiet dr-btn--small"
          href={PRO}
        >
          {f.label}
        </Link>
      ))}
    </>
  );
}

export const issueKey = (issue: StudioIssue) =>
  `${issue.rule}:${issue.at.row}:${issue.at.block ?? ''}`;

/** Check: what to fix before publishing, what is good to know, and what passes. */
export function StudioCheck({
  editor,
  onInput,
}: {
  editor: StudioEditorModel;
  onInput: OnInput;
}) {
  const { studio, draft, count, shown } = editor;
  const { check } = studio;
  const heading = useRef<HTMLHeadingElement>(null);
  // The last fix done, or the preview's answer to "Show me", whichever came last.
  const [said, setSaid] = useState({
    text: '',
    notYet: false,
    round: shown?.round ?? 0,
  });
  if (shown && shown.round !== said.round)
    setSaid({
      text: showWords(shown.n, shown.found),
      notYet: shown.found === 'none',
      round: shown.round,
    });
  const numbered = numberFindings(check, draft);
  const passing = passingWords(check).map(passingLine);
  const spot = (found: NumberedFinding | null | undefined) =>
    found && (
      <span className="dr-stu__spot">
        <i aria-hidden="true">{found.n}</i>
        {found.thumb && <Thumb imageId={found.thumb} images={studio.images} />}
      </span>
    );
  const showMe = (found: NumberedFinding | null | undefined) =>
    found && (
      <button
        type="button"
        className="dr-btn dr-btn--quiet dr-btn--small"
        aria-label={`Show me spot ${found.n} on the preview`}
        onClick={() => editor.showSpot(found.spot)}
      >
        Show me
      </button>
    );
  return (
    <>
      <h2 ref={heading} tabIndex={-1}>
        {count ? `${count} to fix before you publish` : 'Everything looks good'}
      </h2>
      <p className="dr-hint">These run on every change.</p>
      <p className={said.notYet ? 'dr-hint' : 'sr-only'} role="status">
        {said.text}
      </p>
      {count > 0 && (
        <ul className="dr-stu__found">
          {check.issues.map((issue, k) => (
            <li key={issueKey(issue)}>
              {spot(numbered.issues[k])}
              <span>
                <b>{issue.message}</b>
                {issue.detail && <small>{issue.detail}</small>}
              </span>
              <div>
                <Fixes
                  issue={issue}
                  onNow={(fixId, label) => {
                    studio.fix(issue, fixId);
                    setSaid((last) => ({
                      ...last,
                      text: `Done: ${label.toLowerCase()}.`,
                      notYet: false,
                    }));
                    // The finding and its buttons go: the count is what to read next.
                    heading.current?.focus();
                  }}
                  onInput={onInput}
                />
                {showMe(numbered.issues[k])}
              </div>
            </li>
          ))}
        </ul>
      )}
      {check.notices.length > 0 && (
        <>
          <h3 className="dr-seth">Good to know</h3>
          <ul className="dr-stu__found">
            {check.notices.map((notice, k) => (
              <li key={notice.message}>
                {spot(numbered.notices[k])}
                <span>{notice.message}</span>
                <div>
                  {notice.rule === 'cover-photo' ? (
                    <button
                      type="button"
                      className="dr-btn dr-btn--quiet dr-btn--small"
                      onClick={() => editor.openCoverPicker()}
                    >
                      Add a photo
                    </button>
                  ) : (
                    showMe(numbered.notices[k])
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {passing.length > 0 && (
        <>
          <h3 className="dr-seth">{count ? 'Passing' : 'What we checked'}</h3>
          <ul className="dr-stu__passing">
            {passing.map((words) => (
              <li key={words}>
                <NavIcon name="check" />
                {words}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
