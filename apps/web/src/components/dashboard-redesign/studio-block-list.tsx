'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { STUDIO_LIMITS as L, type StudioBlock } from '@tipme/contracts';
import { BlockForm, PHOTO_LIMITS } from '@/app/dashboard/studio/block-forms';
import {
  KIND_LABEL,
  addBlock,
  addKinds,
  addReasons,
  blockCounts,
  blockSummary,
  freshId,
  moveBlock,
  movedWords,
  newBlock,
  removeBlock,
  updateBlock,
  type FixField,
} from '@/app/dashboard/studio/blocks-model';
import { studioPhotoSaver } from '@/app/dashboard/studio/save-photo';
import { useDoublePressGuard } from '@/app/dashboard/studio/starter-card';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { PRO } from '@/lib/dashboard-nav';
import {
  addTitle,
  blockName,
  blockProblem,
  blockWords,
  kindHint,
} from '@/lib/redesign-studio';
import { Main, Problem, Quiet, SetSheet } from './settings-parts';
import { ProTag, StarterOffer } from './studio-look';

type Open =
  | { sheet: 'add' }
  | { sheet: 'new'; block: StudioBlock }
  | { sheet: 'edit'; block: StudioBlock; field: FixField | null }
  | null;

/** Blocks: what is on the page under the tip form's side, in order. Each opens in its own sheet. */
export function StudioBlocks({
  editor,
  say,
}: {
  editor: StudioEditorModel;
  say: (words: string) => void;
}) {
  const { draft, studio, starter, target, readOnly } = editor;
  const [open, setOpen] = useState<Open>(null);
  const [said, setSaid] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const guard = useDoublePressGuard();
  /** A control to focus once the list is drawn in its new order. */
  const focusNext = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    const el = root.current?.querySelector<HTMLElement>(focusNext.current);
    focusNext.current = null;
    el?.focus();
  });
  // The check sent the person here to fix a block: open it at the field, once per press.
  const [handled, setHandled] = useState(0);
  if (target && target.n !== handled) {
    setHandled(target.n);
    const block = draft.blocks.find((b) => b.id === target.block);
    if (block) setOpen({ sheet: 'edit', block, field: target.field });
  }

  // Changed elsewhere: the panel can't be used, and an old copy must not come back after "Show the
  // latest".
  if (readOnly && open) setOpen(null);

  const total = draft.blocks.length;
  const full = addReasons(draft).all;
  const move = (block: StudioBlock, index: number, to: 'up' | 'down') => {
    if (!moveBlock(draft, block.id, to)) {
      setSaid(`Already ${to === 'up' ? 'first' : 'last'}.`);
      return;
    }
    studio.update((doc) => moveBlock(doc, block.id, to) ?? doc);
    setSaid(movedWords(block.kind, index + (to === 'up' ? -1 : 1), total));
    focusNext.current = `[data-block="${block.id}"] [data-move="${to}"]`;
  };
  return (
    <div ref={root} onClickCapture={guard.onClickCapture}>
      <h2>Blocks</h2>
      <p className="dr-hint">
        They show on your page in this order. Your name and the tip form always
        stay.
      </p>
      <p className="sr-only" role="status">
        {said}
      </p>
      {total === 0 ? (
        <>
          <p className="dr-hint">No blocks yet.</p>
          {starter && (
            <StarterOffer
              starter={starter}
              before={() => {
                guard.arm();
                focusNext.current = '[data-block] button, [data-add-block]';
              }}
            />
          )}
        </>
      ) : (
        <ol className="dr-setlinks dr-stu__blocks" aria-label="Your blocks">
          {draft.blocks.map((block, index) => {
            const name = blockName(block, KIND_LABEL[block.kind]);
            const issue = studio.check.issues.find(
              (i) => i.at.block === block.id,
            );
            return (
              <li key={block.id} data-block={block.id}>
                <span>
                  <b>{name}</b>
                  <small data-bad={issue ? true : undefined}>
                    {issue?.message ?? blockWords(block, blockSummary(block))}
                  </small>
                </span>
                <button
                  type="button"
                  className="dps-icon"
                  aria-label={`Edit ${name}, ${index + 1} of ${total}`}
                  onClick={() => setOpen({ sheet: 'edit', block, field: null })}
                >
                  <NavIcon name="pen" />
                </button>
                {(['up', 'down'] as const).map((to) => (
                  <button
                    key={to}
                    type="button"
                    className="dps-icon"
                    data-move={to}
                    aria-label={`Move ${name} ${to}`}
                    aria-disabled={
                      index === (to === 'up' ? 0 : total - 1) || undefined
                    }
                    onClick={() => move(block, index, to)}
                  >
                    <NavIcon name="chev" />
                  </button>
                ))}
              </li>
            );
          })}
        </ol>
      )}
      {full ? (
        <p className="dr-problem">{full}</p>
      ) : (
        <button
          type="button"
          className="dr-btn dr-btn--purple dr-btn--small"
          data-add-block
          onClick={() => setOpen({ sheet: 'add' })}
        >
          <NavIcon name="plus" />
          Add a block
        </button>
      )}
      {open?.sheet === 'add' && (
        <AddSheet
          editor={editor}
          onClose={() => setOpen(null)}
          onPick={(block) => setOpen({ sheet: 'new', block })}
        />
      )}
      {open && open.sheet !== 'add' && (
        <BlockSheet
          key={open.block.id}
          editor={editor}
          start={open.block}
          isNew={open.sheet === 'new'}
          field={open.sheet === 'edit' ? open.field : null}
          onClose={() => setOpen(null)}
          onKeep={(block) => {
            const adding = open.sheet === 'new';
            studio.update((doc) =>
              adding
                ? addBlock(doc, block)
                : updateBlock(doc, block.id, () => block),
            );
            setOpen(null);
            say(
              `${adding ? 'Added' : 'Saved'}. People see it once you publish.`,
            );
          }}
          onRemove={() => {
            studio.update((doc) => removeBlock(doc, open.block.id));
            focusNext.current = '[data-add-block]';
            setOpen(null);
            say('Removed. Undo brings it back.');
          }}
        />
      )}
    </div>
  );
}

function AddSheet({
  editor,
  onClose,
  onPick,
}: {
  editor: StudioEditorModel;
  onClose: () => void;
  onPick: (block: StudioBlock) => void;
}) {
  const { draft, plan } = editor;
  const reasons = addReasons(draft);
  // Said in the sheet: a line at the bottom of the screen would be behind it.
  const [pro, setPro] = useState<string | null>(null);
  return (
    <SetSheet title="Add a block" onClose={onClose}>
      <div role="status">
        {pro && (
          <div className="dr-slip">
            {pro} blocks come with Pro.
            <Link className="dr-panel__link" href={PRO}>
              See Pro
            </Link>
          </div>
        )}
      </div>
      <div className="dr-setlist dr-stu__rows">
        {addKinds(plan).map(({ kind, label, pro: needsPro }) => {
          const reason = reasons[kind];
          return (
            <button
              key={kind}
              type="button"
              className="dr-row dr-row--go"
              aria-disabled={reason ? true : undefined}
              onClick={() => {
                if (reason) return;
                if (needsPro) setPro(label);
                else onPick(newBlock(kind, freshId(draft)));
              }}
            >
              <span className="dr-row__words">
                <b>{label}</b>
                <small>{reason ?? kindHint(kind)}</small>
              </span>
              {needsPro && <ProTag />}
              <NavIcon name="chev" />
            </button>
          );
        })}
      </div>
    </SetSheet>
  );
}

/** One block's form over a copy of it: nothing is on the page until it is kept, as one step. */
function BlockSheet({
  editor,
  start,
  isNew,
  field,
  onClose,
  onKeep,
  onRemove,
}: {
  editor: StudioEditorModel;
  start: StudioBlock;
  isNew: boolean;
  field: FixField | null;
  onClose: () => void;
  onKeep: (block: StudioBlock) => void;
  onRemove: () => void;
}) {
  const { studio, draft } = editor;
  const [block, setBlock] = useState(start);
  const [problem, setProblem] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const focus = (at: string) => {
    const el = form.current?.querySelector<HTMLElement>(at);
    const control = el?.matches('input, textarea, button, select')
      ? el
      : el?.querySelector<HTMLElement>('button, input, textarea');
    control?.focus();
    control?.scrollIntoView({ block: 'center' });
  };
  useEffect(() => {
    if (field) focus(`[data-field="${field}"]`);
  }, [field]);

  const savePhoto = studioPhotoSaver(studio.upload);
  const others = blockCounts(removeBlock(draft, start.id)).images;
  const mine = block.kind === 'gallery' ? block.images.length : 0;
  const photoReason =
    others + mine >= L.pageImages
      ? `Your page has ${L.pageImages} photos, the most it can have.`
      : null;
  const needsPhoto = block.kind === 'photo' && !block.imageId;

  const keep = (event: FormEvent) => {
    event.preventDefault();
    // Typed but not in the block: say so rather than lose it.
    if (form.current?.querySelector('[data-unsaved]')) {
      setProblem(
        block.kind === 'events'
          ? 'Finish or clear the event you started first.'
          : 'Finish or clear the service you started first.',
      );
      focus('[data-unsaved]');
      return;
    }
    const wrong = blockProblem(block);
    if (wrong) {
      setProblem(wrong.words);
      if (wrong.field) focus(`[data-field="${wrong.field}"]`);
      return;
    }
    onKeep(block);
  };
  return (
    <SetSheet
      title={
        isNew ? addTitle(block.kind) : blockName(block, KIND_LABEL[block.kind])
      }
      onClose={onClose}
    >
      <form ref={form} className="dr-stu__form" noValidate onSubmit={keep}>
        {needsPhoto ? (
          <div data-field="photo" className="dr-stu__first">
            <ImagePicker
              kind="photo"
              frame={false}
              hasImage={false}
              tile={<span className="pst-thumb" />}
              limits={PHOTO_LIMITS}
              onSave={(picture) =>
                savePhoto(picture, (imageId) => setBlock({ ...block, imageId }))
              }
            />
          </div>
        ) : (
          <BlockForm
            block={block}
            images={studio.images}
            savePhoto={savePhoto}
            photoReason={photoReason}
            placeholder={studio.starterHints[block.id]}
            onChange={(next) => {
              setBlock(next);
              setProblem('');
            }}
          />
        )}
        <Problem text={problem} />
        {!needsPhoto && <Main>{isNew ? 'Add to my page' : 'Save'}</Main>}
      </form>
      {!isNew && <Quiet onClick={onRemove}>Remove this block</Quiet>}
    </SetSheet>
  );
}
