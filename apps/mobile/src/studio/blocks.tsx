import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { STUDIO_LIMITS as L, type StudioBlock } from '@tipme/contracts';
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
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { PRO } from '@/lib/dashboard-nav';
import {
  addTitle,
  blockName,
  blockProblem,
  blockWords,
  kindHint,
} from '@/lib/redesign-studio';
import { Acts } from '~/settings/parts';
import type { InputHandle } from '~/ui/field';
import { Problem, Row, Slip } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Head, Hint, IconAct, ProTag, SHEET_GONE_MS } from './bits';
import { BlockForm, PHOTO_LIMITS } from './block-form';
import { SheetLink, StarterOffer } from './look';

type Open =
  | { sheet: 'add' }
  | { sheet: 'new'; block: StudioBlock }
  | { sheet: 'edit'; block: StudioBlock; field: FixField | null };

/** Blocks: what is on the page beside the tip form, in order. Each opens in the one sheet. */
export function Blocks({ editor }: { editor: StudioEditorModel }) {
  const t = useTheme();
  const { draft, studio, starter, target, readOnly } = editor;
  const [open, setOpen] = useState(false);
  // What is in the sheet stays there while it slides away.
  const [inside, setInside] = useState<Open | null>(null);
  const show = (next: Open) => {
    setInside(next);
    setOpen(true);
  };
  const close = () => setOpen(false);
  // The check sent the person here to fix a block: open it at the field, once per press.
  const [handled, setHandled] = useState(0);
  if (target && target.n !== handled) {
    setHandled(target.n);
    const block = draft.blocks.find((b) => b.id === target.block);
    if (block) show({ sheet: 'edit', block, field: target.field });
  }
  // Changed elsewhere: an old copy must not be kept over the latest.
  if (readOnly && open) setOpen(false);

  const total = draft.blocks.length;
  const full = addReasons(draft).all;
  const move = (block: StudioBlock, index: number, to: 'up' | 'down') => {
    if (!moveBlock(draft, block.id, to)) {
      AccessibilityInfo.announceForAccessibility(
        `Already ${to === 'up' ? 'first' : 'last'}.`,
      );
      return;
    }
    buzz.step();
    studio.update((doc) => moveBlock(doc, block.id, to) ?? doc);
    AccessibilityInfo.announceForAccessibility(
      movedWords(block.kind, index + (to === 'up' ? -1 : 1), total),
    );
  };
  return (
    <>
      <Head>Blocks</Head>
      <Hint>
        They show on your page in this order. Your name and the tip form always
        stay.
      </Hint>
      {total === 0 ? (
        <>
          <Hint>No blocks yet.</Hint>
          {starter && <StarterOffer starter={starter} />}
        </>
      ) : (
        <View accessibilityLabel="Your blocks" style={styles.list}>
          {draft.blocks.map((block, index) => {
            const name = blockName(block, KIND_LABEL[block.kind]);
            const issue = studio.check.issues.find(
              (one) => one.at.block === block.id,
            );
            return (
              <View
                key={block.id}
                testID={`block-${block.id}`}
                style={[
                  styles.row,
                  index
                    ? { borderTopWidth: 1, borderTopColor: t.sheetLine }
                    : null,
                ]}
              >
                <View accessible style={styles.words}>
                  <Txt kind="strong" color={t.sheetInk}>
                    {name}
                  </Txt>
                  <Txt
                    kind="tiny"
                    numberOfLines={issue ? 4 : 2}
                    {...(issue ? { weight: 600 } : {})}
                    color={
                      issue
                        ? t.look === 'dark'
                          ? '#ff9b93'
                          : '#b3261e'
                        : t.sheetQuiet
                    }
                  >
                    {issue?.message ?? blockWords(block, blockSummary(block))}
                  </Txt>
                </View>
                <IconAct
                  icon="pen"
                  label={`Edit ${name}, ${index + 1} of ${total}`}
                  onPress={() => show({ sheet: 'edit', block, field: null })}
                />
                {(['up', 'down'] as const).map((to) => (
                  <IconAct
                    key={to}
                    icon="chev"
                    turn={to === 'up' ? -90 : 90}
                    label={`Move ${name} ${to}`}
                    off={index === (to === 'up' ? 0 : total - 1)}
                    onPress={() => move(block, index, to)}
                  />
                ))}
              </View>
            );
          })}
        </View>
      )}
      {full ? (
        <Problem>{full}</Problem>
      ) : (
        <Button
          label="Add a block"
          kind="purple"
          icon="plus"
          small
          style={styles.add}
          onPress={() => show({ sheet: 'add' })}
        />
      )}
      {inside && (
        <Sheet
          open={open}
          testID="studio-block-sheet"
          title={
            inside.sheet === 'add'
              ? 'Add a block'
              : inside.sheet === 'new'
                ? addTitle(inside.block.kind)
                : blockName(inside.block, KIND_LABEL[inside.block.kind])
          }
          onClose={close}
        >
          {inside.sheet === 'add' ? (
            <AddList
              editor={editor}
              onPick={(block) => show({ sheet: 'new', block })}
            />
          ) : (
            <BlockBody
              // Opened again, the form starts from what the page has.
              key={`${inside.block.id}-${open}`}
              editor={editor}
              start={inside.block}
              isNew={inside.sheet === 'new'}
              field={inside.sheet === 'edit' ? inside.field : null}
              onKeep={(block) => {
                const adding = inside.sheet === 'new';
                studio.update((doc) =>
                  adding
                    ? addBlock(doc, block)
                    : updateBlock(doc, block.id, () => block),
                );
                close();
                say(
                  `${adding ? 'Added' : 'Saved'}. People see it once you publish.`,
                );
              }}
              onRemove={() => {
                studio.update((doc) => removeBlock(doc, inside.block.id));
                close();
                say('Removed. Undo brings it back.');
              }}
            />
          )}
        </Sheet>
      )}
    </>
  );
}

function AddList({
  editor,
  onPick,
}: {
  editor: StudioEditorModel;
  onPick: (block: StudioBlock) => void;
}) {
  const { draft, plan } = editor;
  const reasons = addReasons(draft);
  const [pro, setPro] = useState<string | null>(null);
  return (
    <>
      <View accessibilityLiveRegion="polite">
        {pro && (
          <>
            <Slip>{`${pro} blocks come with Pro.`}</Slip>
            <SheetLink label="See Pro" href={PRO} />
          </>
        )}
      </View>
      {addKinds(plan).map(({ kind, label, pro: needsPro }, i) => {
        const reason = reasons[kind];
        return (
          <Row
            key={kind}
            on="sheet"
            first={i === 0}
            title={label}
            small={reason ?? kindHint(kind)}
            chev={!reason}
            disabled={Boolean(reason)}
            {...(needsPro ? { end: <ProTag /> } : {})}
            onPress={() => {
              if (needsPro) setPro(label);
              else onPick(newBlock(kind, freshId(draft)));
            }}
          />
        );
      })}
    </>
  );
}

/** One block's form over a copy of it: nothing is on the page until it is kept, as one step. */
function BlockBody({
  editor,
  start,
  isNew,
  field,
  onKeep,
  onRemove,
}: {
  editor: StudioEditorModel;
  start: StudioBlock;
  isNew: boolean;
  field: FixField | null;
  onKeep: (block: StudioBlock) => void;
  onRemove: () => void;
}) {
  const { studio, draft } = editor;
  const [block, setBlock] = useState(start);
  const [problem, setProblem] = useState('');
  const fields = useRef(new Map<FixField, InputHandle>());
  const unsaved = useRef(new Set<string>());
  const at = (name: FixField) => (input: InputHandle | null) => {
    if (input) fields.current.set(name, input);
    else fields.current.delete(name);
  };
  useEffect(() => {
    if (!field) return;
    // Once the sheet has come up: the keyboard before that would push it past its place.
    const timer = setTimeout(
      () => fields.current.get(field)?.focus(),
      SHEET_GONE_MS,
    );
    return () => clearTimeout(timer);
  }, [field]);

  const savePhoto = studioPhotoSaver(studio.upload);
  const others = blockCounts(removeBlock(draft, start.id)).images;
  const mine = block.kind === 'gallery' ? block.images.length : 0;
  const photoReason =
    others + mine >= L.pageImages
      ? `Your page has ${L.pageImages} photos, the most it can have.`
      : null;
  const needsPhoto = block.kind === 'photo' && !block.imageId;

  const keep = () => {
    // Typed but not in the block: say so rather than lose it.
    if (unsaved.current.size > 0) {
      setProblem(
        block.kind === 'events'
          ? 'Finish or clear the event you started first.'
          : 'Finish or clear the service you started first.',
      );
      return;
    }
    const wrong = blockProblem(block);
    if (wrong) {
      setProblem(wrong.words);
      if (wrong.field) fields.current.get(wrong.field)?.focus();
      return;
    }
    onKeep(block);
  };
  return (
    <>
      {needsPhoto ? (
        <ImagePicker
          kind="photo"
          frame={false}
          hasImage={false}
          tile={null}
          limits={PHOTO_LIMITS}
          onSave={(picture) =>
            savePhoto(picture, (imageId) => setBlock({ ...block, imageId }))
          }
        />
      ) : (
        <BlockForm
          block={block}
          images={studio.images}
          savePhoto={savePhoto}
          photoReason={photoReason}
          placeholder={studio.starterHints[block.id]}
          at={at}
          unsaved={unsaved}
          onChange={(next) => {
            setBlock(next);
            setProblem('');
          }}
        />
      )}
      <Problem>{problem}</Problem>
      <Acts>
        {!needsPhoto && (
          <Button
            full
            label={isNew ? 'Add to my page' : 'Save'}
            onPress={keep}
          />
        )}
        {!isNew && (
          <Button
            full
            kind="quiet"
            label="Remove this block"
            onPress={onRemove}
          />
        )}
      </Acts>
    </>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 8, marginBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    paddingVertical: 6,
  },
  words: { flex: 1, minWidth: 0, paddingRight: 4 },
  add: { marginTop: 10 },
});
