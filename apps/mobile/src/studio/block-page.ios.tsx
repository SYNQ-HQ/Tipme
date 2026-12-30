import DateTimePicker from '@expo/ui/community/datetime-picker';
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { StyleSheet, View } from 'react-native';
import {
  STUDIO_LIMITS as L,
  type StudioBlock,
  type StudioImageRef,
} from '@tipme/contracts';
import {
  KIND_LABEL,
  addBlock,
  blockCounts,
  fitText,
  removeBlock,
  textVariant,
  updateBlock,
  type FixField,
} from '@/app/dashboard/studio/blocks-model';
import { studioPhotoSaver } from '@/app/dashboard/studio/save-photo';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { blockProblem } from '@/lib/redesign-studio';
import type { FlowPage } from '~/shell/flow';
import {
  ListField,
  ListRow,
  ListSwitch,
  Section,
  type InputHandle,
} from '~/ui/list';
import { Chips, Problem } from '~/ui/parts';
import { TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Thumb } from './bits';
import { PHOTO_LIMITS, videoFits, videoProblem } from './block-form';
import { eventDraft, readEvent, readService, serviceDraft } from './item-form';
import { askDiscard } from './leaving';
import { dateOf, dateShown } from './when';

type ServiceDraft = ReturnType<typeof serviceDraft>;
type EventDraft = ReturnType<typeof eventDraft>;
type Of<K extends StudioBlock['kind']> = Extract<StudioBlock, { kind: K }>;
/** One line of a list as it is typed; `id` keeps its fields its own while others come and go. */
type Line<D> = D & { id: number };
/** One block as it is being changed: nothing is on the page until the tick. */
interface Draft {
  block: StudioBlock;
  services: readonly Line<ServiceDraft>[];
  events: readonly Line<EventDraft>[];
}
interface Opened {
  start: StudioBlock;
  isNew: boolean;
  field: FixField | null;
  /** As it was when it opened, to know whether anything changed. */
  was: string;
}
export type OpenBlock = (
  block: StudioBlock,
  how?: { isNew?: boolean; field?: FixField },
) => void;

const two = (n: number) => String(n).padStart(2, '0');
const dayOf = (at: Date) =>
  `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
const draftOf = (block: StudioBlock): Draft => ({
  block,
  services:
    block.kind === 'services'
      ? block.items.map((one, id) => {
          const draft = serviceDraft(one);
          return { ...draft, price: grouped(draft.price), id };
        })
      : [],
  events:
    block.kind === 'events'
      ? block.items.map((one, id) => ({ ...eventDraft(one), id }))
      : [],
});
const nextId = (all: readonly { id: number }[]) =>
  Math.max(-1, ...all.map((one) => one.id)) + 1;
const newService = (id: number) => ({ ...serviceDraft(), id });
const newEvent = (id: number) => ({
  ...eventDraft(),
  date: dateShown(dayOf(new Date())),
  id,
});
/** Added and never filled in: it goes without a word. */
const emptyService = (d: ServiceDraft) =>
  !d.name.trim() && !d.detail.trim() && !d.price.trim();
const emptyEvent = (d: EventDraft) =>
  !d.title.trim() && !d.place.trim() && !d.note.trim();

const without = <T extends object>(from: T, key: keyof T): T => {
  const copy = { ...from };
  delete copy[key];
  return copy;
};
const captioned = <T extends Of<'photo'> | Of<'video'>>(block: T): T => {
  const caption = fitText(block.caption ?? '', L.caption);
  return caption ? { ...block, caption } : without(block, 'caption');
};
/** The words as the page keeps them: cleaned and cut only now, so a space can be typed. */
function cleaned(block: StudioBlock): StudioBlock {
  switch (block.kind) {
    case 'text':
      return {
        ...block,
        text: fitText(
          block.text,
          block.variant === 'heading' ? L.headingText : L.paragraphText,
          block.variant === 'paragraph',
        ),
      };
    case 'quote':
      return { ...block, text: fitText(block.text, L.quoteText) };
    case 'photo':
      return captioned({ ...block, alt: fitText(block.alt, L.alt) });
    case 'gallery':
      return {
        ...block,
        images: block.images.map((one) => ({
          ...one,
          alt: fitText(one.alt, L.alt),
        })),
      };
    case 'video':
      return captioned({ ...block, url: block.url.trim() });
    default:
      return block;
  }
}

/** The page of one block, opened over Design: changed here, kept by its tick, or left as it was. */
export function useBlockPage(editor: StudioEditorModel): {
  open: OpenBlock;
  close: () => void;
  /** Back, asking first when something typed would go. */
  back: () => void;
  changed: boolean;
  page: FlowPage | null;
} {
  const { studio } = editor;
  const [opened, setOpened] = useState<Opened | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** What is wrong, by line for a list; -1 is the whole block. */
  const [wrong, setWrong] = useState<{ at: number; words: string } | null>(
    null,
  );
  const fields = useRef(new Map<FixField, InputHandle>());
  const close = () => {
    setOpened(null);
    setDraft(null);
    setWrong(null);
  };
  const open: OpenBlock = (block, { isNew = false, field } = {}) => {
    const first = draftOf(block);
    if (isNew && block.kind === 'services') first.services = [newService(0)];
    if (isNew && block.kind === 'events') first.events = [newEvent(0)];
    setOpened({
      start: block,
      isNew,
      field: field ?? null,
      was: JSON.stringify(first),
    });
    setDraft(first);
    setWrong(null);
  };
  if (!opened || !draft)
    return { open, close, back: close, changed: false, page: null };

  const { start, isNew, field } = opened;
  const changed = JSON.stringify(draft) !== opened.was;
  const change = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setWrong(null);
  };
  /** The block with its list read from what was typed, or the line that isn't whole. */
  const read = (): StudioBlock | { at: number; words: string } => {
    const block = cleaned(draft.block);
    if (block.kind !== 'services' && block.kind !== 'events') return block;
    const items = [];
    const lines = block.kind === 'services' ? draft.services : draft.events;
    for (const line of lines) {
      if (
        block.kind === 'services'
          ? emptyService(line as ServiceDraft)
          : emptyEvent(line as EventDraft)
      )
        continue;
      const result =
        block.kind === 'services'
          ? readService(line as ServiceDraft)
          : readEvent(line as EventDraft);
      if (!result.ok) return { at: line.id, words: result.missing };
      items.push(result.item);
    }
    return { ...block, items } as StudioBlock;
  };
  const keep = () => {
    const block = read();
    const problem = 'at' in block ? block : blockProblem(block);
    if (problem) {
      setWrong({ at: 'at' in problem ? problem.at : -1, words: problem.words });
      if ('field' in problem && problem.field)
        fields.current.get(problem.field)?.focus();
      return;
    }
    const kept = block as StudioBlock;
    studio.update((doc) =>
      isNew ? addBlock(doc, kept) : updateBlock(doc, kept.id, () => kept),
    );
    close();
  };
  const { block } = draft;
  // Where one field is the whole of it, the tick waits for that; elsewhere pressing it says what is missing.
  const bare =
    (block.kind === 'text' || block.kind === 'quote') && !block.text.trim();
  const off =
    !changed || bare || (block.kind === 'video' && !videoFits(block.url));
  return {
    open,
    close,
    back: () => (changed ? askDiscard(close) : close()),
    changed,
    page: {
      key: 'block',
      title: KIND_LABEL[start.kind],
      small: true,
      asks: changed,
      acts: [{ label: 'Done', main: true, disabled: off, onPress: keep }],
      body: (
        <Body
          key={start.id}
          editor={editor}
          draft={draft}
          change={change}
          wrong={wrong}
          field={field}
          fields={fields}
          onRemove={
            isNew
              ? undefined
              : () => {
                  studio.update((doc) => removeBlock(doc, start.id));
                  close();
                  say('Removed. Undo brings it back.');
                }
          }
        />
      ),
    },
  };
}

interface BodyProps {
  editor: StudioEditorModel;
  draft: Draft;
  change: (next: Partial<Draft>) => void;
  wrong: { at: number; words: string } | null;
  field: FixField | null;
  fields: RefObject<Map<FixField, InputHandle>>;
}
/** After the page has slid in: the keyboard before that would make it jump. */
const SLID_MS = 450;

function Body({ onRemove, ...props }: BodyProps & { onRemove?: () => void }) {
  const { wrong, field, fields } = props;
  useEffect(() => {
    if (!field) return;
    const timer = setTimeout(() => fields.current.get(field)?.focus(), SLID_MS);
    return () => clearTimeout(timer);
  }, [field, fields]);
  return (
    <Screen testID="studio-block">
      <Fields {...props} />
      <Problem>{wrong?.at === -1 ? wrong.words : null}</Problem>
      {onRemove && (
        <Section>
          <ListRow title="Remove block" ink="bad" onPress={onRemove} />
        </Section>
      )}
    </Screen>
  );
}

const TEXT_KINDS = [
  { id: 'heading', label: 'Heading' },
  { id: 'paragraph', label: 'Paragraph' },
] as const;

function Fields({ editor, draft, change, wrong, fields }: BodyProps) {
  const { studio } = editor;
  const { block } = draft;
  const set = (next: StudioBlock) => change({ block: next });
  const at = (name: FixField) => (input: InputHandle | null) => {
    if (input) fields.current.set(name, input);
    else fields.current.delete(name);
  };
  switch (block.kind) {
    case 'text': {
      const heading = block.variant === 'heading';
      const max = heading ? L.headingText : L.paragraphText;
      return (
        <>
          <View style={styles.kinds}>
            <Chips
              fill
              label="Kind of text"
              options={TEXT_KINDS}
              value={block.variant}
              onChange={(variant) => {
                if (variant !== block.variant)
                  set(textVariant(cleaned(block) as Of<'text'>, variant));
              }}
            />
          </View>
          <Section
            foot={
              heading
                ? undefined
                : 'Leave a blank line between paragraphs (up to 4).'
            }
          >
            <ListField
              ref={at('text')}
              label={heading ? 'Words' : 'Text'}
              hideLabel
              multiline={!heading}
              maxLength={max}
              room={max - [...block.text].length}
              placeholder={studio.starterHints[block.id] ?? 'Your words'}
              value={block.text}
              onChangeText={(text) => set({ ...block, text })}
            />
          </Section>
        </>
      );
    }
    case 'quote':
      return (
        <Section>
          <ListField
            ref={at('text')}
            label="Quote"
            hideLabel
            multiline
            maxLength={L.quoteText}
            room={L.quoteText - [...block.text].length}
            placeholder="Something someone said"
            value={block.text}
            onChangeText={(text) => set({ ...block, text })}
          />
        </Section>
      );
    case 'video':
      return <VideoFields block={block} set={set} at={at('link')} />;
    case 'photo':
      return (
        <PhotoFields
          editor={editor}
          image={block}
          at={at('alt')}
          onImage={(imageId) => set({ ...block, imageId })}
          onChange={({ alt, decorative }) =>
            set(
              decorative
                ? { ...block, alt, decorative }
                : { ...without(block, 'decorative'), alt },
            )
          }
        >
          <CaptionField block={block} set={set} />
        </PhotoFields>
      );
    case 'gallery':
      return <GalleryFields editor={editor} block={block} set={set} />;
    case 'services':
      return <ServiceLines draft={draft} change={change} wrong={wrong} />;
    case 'events':
      return <EventLines draft={draft} change={change} wrong={wrong} />;
    case 'supporters':
      return null;
  }
}

const CaptionField = ({
  block,
  set,
}: {
  block: Of<'photo'> | Of<'video'>;
  set: (next: StudioBlock) => void;
}) => (
  <ListField
    label="Caption"
    placeholder="Optional"
    maxLength={L.caption}
    value={block.caption ?? ''}
    onChangeText={(caption) => set({ ...block, caption })}
  />
);

function VideoFields({
  block,
  set,
  at,
}: {
  block: Of<'video'>;
  set: (next: StudioBlock) => void;
  at: (input: InputHandle | null) => void;
}) {
  const [left, setLeft] = useState(false);
  const problem = left ? videoProblem(block.url) : null;
  return (
    <Section
      foot={problem ?? 'YouTube, TikTok or Audiomack.'}
      bad={problem !== null}
    >
      <ListField
        ref={at}
        label="Link"
        keyboardType="url"
        textContentType="URL"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={L.videoUrl}
        value={block.url}
        onChangeText={(url) => set({ ...block, url })}
        onBlur={() => setLeft(true)}
      />
      <CaptionField block={block} set={set} />
    </Section>
  );
}

/** One photo: which it is, and what it shows for people who can't see it. */
function PhotoFields({
  editor,
  image,
  onImage,
  onChange,
  onRemove,
  at,
  children,
}: {
  editor: StudioEditorModel;
  image: StudioImageRef;
  onImage: (imageId: string) => void;
  onChange: (next: StudioImageRef) => void;
  onRemove?: () => void;
  at?: (input: InputHandle | null) => void;
  children?: ReactNode;
}) {
  const { studio } = editor;
  return (
    <ImagePicker
      kind="photo"
      frame={false}
      hasImage={Boolean(image.imageId)}
      tile={null}
      limits={PHOTO_LIMITS}
      onSave={(picture) => studioPhotoSaver(studio.upload)(picture, onImage)}
      around={(_, { choose, saving }) =>
        image.imageId ? (
          <Section foot="Describe it for people who can’t see it.">
            <ListRow
              key="photo"
              title={saving ? 'Saving…' : 'Change photo'}
              ink="link"
              before={
                <Thumb
                  imageId={image.imageId}
                  images={studio.images}
                  size={56}
                />
              }
              busy={saving}
              onPress={choose}
            />
            {!image.decorative && (
              <ListField
                key="alt"
                ref={at}
                label="Description"
                multiline
                maxLength={L.alt}
                room={L.alt - [...image.alt].length}
                value={image.alt}
                onChangeText={(alt) => onChange({ ...image, alt })}
              />
            )}
            <ListSwitch
              key="decorative"
              label="Only decoration"
              value={image.decorative === true}
              onChange={(on) =>
                onChange(
                  on
                    ? { ...image, decorative: true }
                    : without(image, 'decorative'),
                )
              }
            />
            {children}
            {onRemove && (
              <ListRow
                key="remove"
                title="Remove photo"
                ink="bad"
                onPress={onRemove}
              />
            )}
          </Section>
        ) : (
          <Section foot={PHOTO_LIMITS}>
            <ListRow
              icon="photo"
              title={saving ? 'Saving your photo…' : 'Choose photo'}
              busy={saving}
              onPress={choose}
            />
          </Section>
        )
      }
    />
  );
}

function GalleryFields({
  editor,
  block,
  set,
}: {
  editor: StudioEditorModel;
  block: Of<'gallery'>;
  set: (next: StudioBlock) => void;
}) {
  const { images } = block;
  const elsewhere = blockCounts(removeBlock(editor.draft, block.id)).images;
  const full =
    images.length >= L.galleryImages
      ? `A gallery holds ${L.galleryImages} photos.`
      : elsewhere + images.length >= L.pageImages
        ? `Your page has ${L.pageImages} photos, the most it can have.`
        : null;
  const put = (i: number, next: StudioImageRef) =>
    set({ ...block, images: images.map((one, k) => (k === i ? next : one)) });
  return (
    <>
      {images.map((image, i) => (
        <PhotoFields
          key={`${image.imageId}-${i}`}
          editor={editor}
          image={image}
          onImage={(imageId) => put(i, { ...image, imageId })}
          onChange={(next) => put(i, next)}
          onRemove={() =>
            set({ ...block, images: images.filter((_, k) => k !== i) })
          }
        />
      ))}
      {full ? (
        <Section foot={full} />
      ) : (
        <PhotoFields
          key={`new-${images.length}`}
          editor={editor}
          image={{ imageId: '', alt: '' }}
          onImage={(imageId) =>
            set({ ...block, images: [...images, { imageId, alt: '' }] })
          }
          onChange={() => undefined}
        />
      )}
    </>
  );
}

type LinesProps = Pick<BodyProps, 'draft' | 'change' | 'wrong'>;
function ServiceLines({ draft, change, wrong }: LinesProps) {
  const all = draft.services;
  const put = (id: number, next: Partial<ServiceDraft>) =>
    change({
      services: all.map((one) => (one.id === id ? { ...one, ...next } : one)),
    });
  return (
    <>
      {all.map((one) => (
        <Section
          key={one.id}
          foot={wrong?.at === one.id ? wrong.words : undefined}
          bad={wrong?.at === one.id}
        >
          <ListField
            label="Name"
            maxLength={L.serviceName}
            value={one.name}
            onChangeText={(name) => put(one.id, { name })}
          />
          <ListField
            label="Detail"
            placeholder="Optional"
            maxLength={L.serviceDetail}
            value={one.detail}
            onChangeText={(detail) => put(one.id, { detail })}
          />
          <ListField
            label="Price"
            right
            placeholder="₦"
            keyboardType="number-pad"
            value={one.price}
            onChangeText={(price) => put(one.id, { price: grouped(price) })}
          />
          <ListSwitch
            label="Show “from”"
            value={one.from}
            onChange={(from) => put(one.id, { from })}
          />
          {all.length > 1 && (
            <ListRow
              title="Remove service"
              ink="bad"
              onPress={() =>
                change({ services: all.filter(({ id }) => id !== one.id) })
              }
            />
          )}
        </Section>
      ))}
      <Section
        foot={
          all.length >= L.services
            ? `A page shows up to ${L.services} services.`
            : 'Prices are for information. Tips are still gifts.'
        }
      >
        {all.length < L.services && (
          <ListRow
            title="Add service"
            ink="link"
            onPress={() =>
              change({ services: [...all, newService(nextId(all))] })
            }
          />
        )}
      </Section>
    </>
  );
}
/** "20000" → "20,000", as it is typed. */
const grouped = (typed: string) =>
  typed.replace(/\D/g, '').replace(/\B(?=(\d{3})+$)/g, ',');

function EventLines({ draft, change, wrong }: LinesProps) {
  const t = useTheme();
  const all = draft.events;
  const put = (id: number, next: Partial<EventDraft>) =>
    change({
      events: all.map((one) => (one.id === id ? { ...one, ...next } : one)),
    });
  const look = {
    display: 'compact',
    accentColor: t.dark ? t.link : BRAND.purple,
  } as const;
  return (
    <>
      {all.map((one) => (
        <Section
          key={one.id}
          foot={wrong?.at === one.id ? wrong.words : undefined}
          bad={wrong?.at === one.id}
        >
          <ListField
            key="name"
            label="Name"
            maxLength={L.eventTitle}
            value={one.title}
            onChangeText={(title) => put(one.id, { title })}
          />
          <ListRow
            key="date"
            title="Date"
            end={
              <DateTimePicker
                {...look}
                testID="event-date"
                mode="date"
                value={
                  new Date(`${dateOf(one.date) ?? dayOf(new Date())}T12:00:00`)
                }
                onValueChange={(_, at) =>
                  put(one.id, { date: dateShown(dayOf(at)) })
                }
              />
            }
          />
          {one.time ? (
            <ListRow
              key="time"
              title="Time"
              end={
                <>
                  <DateTimePicker
                    {...look}
                    testID="event-time"
                    mode="time"
                    value={new Date(`2027-01-01T${one.time}:00`)}
                    onValueChange={(_, at) =>
                      put(one.id, {
                        time: `${two(at.getHours())}:${two(at.getMinutes())}`,
                      })
                    }
                  />
                  <TextButton
                    label="Remove"
                    accessibilityLabel="Remove time"
                    onPress={() => put(one.id, { time: '' })}
                  />
                </>
              }
            />
          ) : (
            <ListRow
              key="time"
              title="Add time"
              ink="link"
              onPress={() => put(one.id, { time: '18:00' })}
            />
          )}
          <ListField
            key="place"
            label="Place"
            placeholder="Optional"
            maxLength={L.eventPlace}
            value={one.place}
            onChangeText={(place) => put(one.id, { place })}
          />
          <ListField
            key="note"
            label="Note"
            placeholder="Optional"
            maxLength={L.eventNote}
            value={one.note}
            onChangeText={(note) => put(one.id, { note })}
          />
          {all.length > 1 && (
            <ListRow
              key="remove"
              title="Remove event"
              ink="bad"
              onPress={() =>
                change({ events: all.filter(({ id }) => id !== one.id) })
              }
            />
          )}
        </Section>
      ))}
      <Section
        foot={
          all.length >= L.events
            ? `A page shows up to ${L.events} events.`
            : 'Events hide once their date has passed.'
        }
      >
        {all.length < L.events && (
          <ListRow
            title="Add event"
            ink="link"
            onPress={() => change({ events: [...all, newEvent(nextId(all))] })}
          />
        )}
      </Section>
    </>
  );
}

const styles = StyleSheet.create({ kinds: { marginBottom: 6 } });
