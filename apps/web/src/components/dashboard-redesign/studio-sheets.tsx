'use client';
import { useEffect, useRef } from 'react';
import { TEMPLATE_COPY, type StudioIssue } from '@tipme/contracts';
import { TEMPLATE_UI } from '@/app/dashboard/studio/template-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import type { CoverDraft } from '@/lib/cover-choice';
import { failureWords, publishLines } from '@/lib/redesign-studio';
import { Heart } from './heart';
import { Pair } from './parts';
import { Main, Quiet, SetSheet } from './settings-parts';
import { Fixes, issueKey } from './studio-check';
import { TemplateAsk } from './studio-look';

/** Publish, Discard and setup's template question, each in this design's sheet. */
export function StudioSheets({
  editor,
  onInput,
  chosen,
  say,
  done,
  onDone,
}: {
  editor: StudioEditorModel;
  onInput: (issue: StudioIssue, fixId: string) => void;
  chosen: CoverDraft;
  say: (words: string) => void;
  done: boolean;
  onDone: (done: boolean) => void;
}) {
  const { gate, discardAsk, setupAsk, studio, plan } = editor;
  return (
    <>
      {gate && (
        <PublishSheet
          editor={editor}
          gate={gate}
          chosen={chosen}
          onInput={onInput}
          onPublished={() => onDone(true)}
        />
      )}
      {done && <DoneSheet onClose={() => onDone(false)} editor={editor} />}
      {discardAsk && (
        <SetSheet
          title="Discard your changes?"
          busy={discardAsk.busy}
          onClose={() => editor.setDiscardAsk(null)}
        >
          <p className="dr-hint">
            Your page stays as it is now. Everything that was waiting to be
            published goes.
          </p>
          <p className="dr-problem" role="alert">
            {discardAsk.failed &&
              'Your changes weren’t discarded. Try again in a moment.'}
          </p>
          <Main
            type="button"
            busy={discardAsk.busy}
            onClick={() =>
              void editor.discard().then((gone) => {
                if (gone) say('Your changes are gone');
              })
            }
          >
            Discard changes
          </Main>
          <Quiet
            disabled={discardAsk.busy}
            onClick={() => editor.setDiscardAsk(null)}
          >
            Keep editing
          </Quiet>
        </SetSheet>
      )}
      {setupAsk && (
        <SetSheet
          title={TEMPLATE_UI.confirmTitle(TEMPLATE_COPY.name[setupAsk])}
          onClose={editor.closeSetup}
        >
          <TemplateAsk free={plan !== 'pro' && !studio.stale} />
          <Main type="button" onClick={editor.acceptSetup}>
            {plan === 'pro' ? TEMPLATE_UI.confirmYes : 'Try it'}
          </Main>
          <Quiet onClick={editor.closeSetup}>{TEMPLATE_UI.confirmNo}</Quiet>
        </SetSheet>
      )}
    </>
  );
}

function PublishSheet({
  editor,
  gate,
  chosen,
  onInput,
  onPublished,
}: {
  editor: StudioEditorModel;
  gate: NonNullable<StudioEditorModel['gate']>;
  chosen: CoverDraft;
  onInput: (issue: StudioIssue, fixId: string) => void;
  onPublished: () => void;
}) {
  const { studio, readOnly, draft, profile } = editor;
  const { issues } = studio.check;
  const busyBox = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLParagraphElement>(null);
  // The button that was pressed goes while it publishes: focus moves to what is said instead.
  useEffect(() => {
    if (gate.busy) busyBox.current?.focus();
  }, [gate.busy]);
  if (gate.busy)
    return (
      <SetSheet title="Publishing" busy onClose={() => editor.closeGate()}>
        <div
          ref={busyBox}
          className="dr-stu__heart"
          role="status"
          tabIndex={-1}
        >
          <Heart mood="busy" />
          <p>Putting it on your page…</p>
        </div>
      </SetSheet>
    );
  if (issues.length)
    return (
      <SetSheet
        title="Fix this before you publish"
        onClose={() => editor.closeGate()}
      >
        <p ref={first} tabIndex={-1} className="dr-hint">
          {issues.length === 1 ? '1 thing' : `${issues.length} things`} to fix.
          {studio.save === 'saved' &&
            !studio.previewing &&
            ' Your changes are saved.'}
        </p>
        <ul className="dr-stu__found">
          {issues.map((issue) => (
            <li key={issueKey(issue)}>
              <span>
                <b>{issue.message}</b>
                {issue.detail && <small>{issue.detail}</small>}
              </span>
              <div>
                <Fixes
                  issue={issue}
                  onNow={(fixId) => {
                    studio.fix(issue, fixId);
                    first.current?.focus();
                  }}
                  onInput={(of, fixId) => {
                    editor.closeGate(false);
                    onInput(of, fixId);
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      </SetSheet>
    );
  const lines = publishLines(
    draft,
    chosen,
    studio.draftCover,
    Boolean(profile.coverChoice?.hasPhoto),
  );
  return (
    <SetSheet title="Publish your page?" onClose={() => editor.closeGate()}>
      <p className="dr-hint">
        Everyone who opens your page will see this design.
      </p>
      <dl className="dr-pairs">
        <Pair label="Look">{lines.look}</Pair>
        <Pair label="Cover">{lines.cover}</Pair>
        <Pair label="Blocks">{lines.blocks}</Pair>
      </dl>
      <p className="dr-problem" role="alert">
        {gate.failure && failureWords(gate.failure, !readOnly, studio.unsaved)}
      </p>
      {gate.failure === 'stale' ? (
        <Main type="button" onClick={() => void editor.showLatest(true)}>
          Show the latest
        </Main>
      ) : (
        <Main
          type="button"
          disabled={readOnly}
          onClick={() =>
            void editor.publish().then((published) => {
              if (published) onPublished();
            })
          }
        >
          Publish
        </Main>
      )}
      <Quiet onClick={() => editor.closeGate()}>Keep editing</Quiet>
    </SetSheet>
  );
}

function DoneSheet({
  editor,
  onClose,
}: {
  editor: StudioEditorModel;
  onClose: () => void;
}) {
  const { share, shared } = useShareLink();
  const { profile } = editor;
  const live = profile.pageState === 'live';
  return (
    <SetSheet
      title={live ? 'Your new look is live' : 'Your new look is ready'}
      onClose={onClose}
    >
      <div className="dr-stu__heart">
        <Heart mood="glad" />
        {!live && <p>People will see it when your page is live.</p>}
      </div>
      {live ? (
        <>
          <a
            className="dr-btn dr-btn--black dr-btn--full"
            href={`/@${profile.handle}`}
            target="_blank"
            rel="noreferrer"
          >
            See my page
          </a>
          <Quiet onClick={() => void share()}>
            {shared || 'Share my link'}
          </Quiet>
        </>
      ) : (
        <Main type="button" onClick={onClose}>
          Done
        </Main>
      )}
    </SetSheet>
  );
}
