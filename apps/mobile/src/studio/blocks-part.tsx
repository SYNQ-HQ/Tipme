import type { StudioBlock } from '@tipme/contracts';
import {
  KIND_LABEL,
  addKinds,
  addReasons,
  blockSummary,
  freshId,
  moveBlock,
  newBlock,
} from '@/app/dashboard/studio/blocks-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { blockName, blockWords } from '@/lib/redesign-studio';
import { Order } from '~/page/order';
import { Icon, type IconName } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Pull } from '~/ui/pull';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import type { OpenBlock } from './block-page';
import { StarterOffer } from './style-part';

const ICONS: Partial<Record<StudioBlock['kind'], IconName>> = {
  text: 'text',
  photo: 'photo',
  gallery: 'gallery',
  video: 'video',
  services: 'tag',
  events: 'cal',
  quote: 'quote',
};

/** Blocks: what is on the page beside the tip form, in order. Each has its own page. */
export function BlocksPart({
  editor,
  open,
}: {
  editor: StudioEditorModel;
  open: OpenBlock;
}) {
  const t = useTheme();
  const { draft, plan, studio } = editor;
  const { blocks } = draft;
  const reasons = addReasons(draft);
  const move = async (block: StudioBlock, by: number) => {
    studio.update((doc) => {
      let next = doc;
      for (let i = 0; i < Math.abs(by); i += 1)
        next = moveBlock(next, block.id, by < 0 ? 'up' : 'down') ?? next;
      return next;
    });
    return true;
  };
  return (
    <>
      <StarterOffer editor={editor} />
      <Section
        foot={
          reasons.all ??
          (blocks.length > 1
            ? 'Drag to reorder. Your name and the tip form always stay.'
            : 'Your name and the tip form always stay.')
        }
      >
        {blocks.length > 0 && (
          <Order
            key="order"
            items={blocks}
            keyOf={(block) => block.id}
            disabled={blocks.length < 2}
            onMove={move}
          >
            {(block, i, grip) => {
              const name = blockName(block, KIND_LABEL[block.kind]);
              const wrong = studio.check.issues.find(
                (one) => one.at.block === block.id,
              );
              const words = blockWords(block, blockSummary(block));
              const acts = (
                [
                  ['up', 'Move up', i > 0, -1],
                  ['down', 'Move down', i < blocks.length - 1, 1],
                ] as const
              ).filter(([, , can]) => can);
              return (
                <ListRow
                  title={name}
                  small={words}
                  lines={1}
                  before={grip}
                  end={wrong && <Icon name="warn" color={t.bad} size={20} />}
                  chev
                  label={`${name}, ${wrong?.message ?? words}`}
                  onPress={() => open(block)}
                  acts={acts.map(([to, label, , by]) => ({
                    name: to,
                    label,
                    onPress: () => void move(block, by),
                  }))}
                />
              );
            }}
          </Order>
        )}
        {!reasons.all && (
          <Pull
            key="add"
            groups={[
              addKinds(plan).map(({ kind, label, pro }) => ({
                label,
                icon: pro ? 'lock' : ICONS[kind],
                off: Boolean(reasons[kind]),
                onPress: () => {
                  if (pro) say(`${label} blocks come with Pro.`);
                  else open(newBlock(kind, freshId(draft)), { isNew: true });
                },
              })),
            ]}
          >
            <ListRow title="Add block" ink="link" role="button" />
          </Pull>
        )}
      </Section>
    </>
  );
}
