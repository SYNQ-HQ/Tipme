import { useState, type ReactNode, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  STUDIO_LIMITS as L,
  parseVideoLink,
  type StudioBlock,
  type StudioImage,
  type StudioImageRef,
} from '@tipme/contracts';
import {
  fitText,
  textVariant,
  type FixField,
} from '@/app/dashboard/studio/blocks-model';
import type { studioPhotoSaver } from '@/app/dashboard/studio/save-photo';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { Field, type InputHandle } from '~/ui/field';
import { Chips, SwitchRow } from '~/ui/parts';
import { Hint, Thumb } from './bits';
import {
  EventFields,
  ItemForm,
  ServiceFields,
  eventDraft,
  readEvent,
  readService,
  serviceDraft,
  type Unsaved,
} from './item-form';

type Of<K extends StudioBlock['kind']> = Extract<StudioBlock, { kind: K }>;
type FormProps<B extends StudioBlock> = {
  block: B;
  onChange: (next: StudioBlock) => void;
  images: readonly StudioImage[];
  savePhoto: ReturnType<typeof studioPhotoSaver>;
  /** Room for more photos on the page, or why not. */
  photoReason: string | null;
  /** A starter heading's hint ("e.g. My work"), shown while it is empty and never saved. */
  placeholder?: string | undefined;
  /** Where a problem sends the person: the field with that name. */
  at: (field: FixField) => Ref<InputHandle>;
  unsaved: Unsaved;
};

export const PHOTO_LIMITS =
  'JPEG, PNG or WebP, up to 5 MB, at least 600 pixels on its shortest side. TipMe removes hidden details such as where it was taken.';

/** Words kept as they are typed; the block gets them cleaned and cut to `max`. */
function WordsField({
  value,
  max,
  paragraph = false,
  onChange,
  ...rest
}: {
  label: string;
  value: string;
  max: number;
  paragraph?: boolean;
  hint?: string | undefined;
  placeholder?: string | undefined;
  ref?: Ref<InputHandle>;
  onChange: (text: string) => void;
}) {
  const [typed, setTyped] = useState(value);
  return (
    <Field
      {...rest}
      multiline={paragraph}
      maxLength={max}
      room={max - [...fitText(typed, max, paragraph)].length}
      value={typed}
      onChangeText={(next) => {
        setTyped(next);
        const text = fitText(next, max, paragraph);
        if (text !== value) onChange(text);
      }}
    />
  );
}

const without = <T extends object>(from: T, key: keyof T): T => {
  const copy = { ...from };
  delete copy[key];
  return copy;
};

const TEXT_KINDS = [
  { id: 'heading', label: 'Heading' },
  { id: 'paragraph', label: 'Paragraph' },
] as const;
function TextForm({ block, onChange, placeholder, at }: FormProps<Of<'text'>>) {
  const heading = block.variant === 'heading';
  return (
    <>
      <Chips
        label="Kind of text"
        on="sheet"
        fill
        options={TEXT_KINDS}
        value={block.variant}
        onChange={(variant) => {
          if (variant !== block.variant) onChange(textVariant(block, variant));
        }}
      />
      <WordsField
        // Its words are cut to the other kind's rules: the field starts again from them.
        key={block.variant}
        ref={at('text')}
        label={heading ? 'Heading' : 'Paragraph'}
        value={block.text}
        max={heading ? L.headingText : L.paragraphText}
        paragraph={!heading}
        placeholder={placeholder}
        hint={
          heading
            ? undefined
            : 'Leave a blank line between paragraphs (up to 4).'
        }
        onChange={(text) => onChange({ ...block, text })}
      />
    </>
  );
}

/** Description and decorative: what every photo has. */
function Describe({
  image,
  index,
  onChange,
  at,
}: {
  image: StudioImageRef;
  index?: number;
  onChange: (next: StudioImageRef) => void;
  at?: FormProps<StudioBlock>['at'];
}) {
  const one = index === undefined ? null : index + 1;
  return (
    <>
      {!image.decorative && (
        <WordsField
          {...(at ? { ref: at('alt') } : {})}
          label={`Description${one ? ` of photo ${one}` : ''}`}
          value={image.alt}
          max={L.alt}
          hint="Say what the photo shows, for people who can’t see it."
          onChange={(alt) => onChange({ ...image, alt })}
        />
      )}
      <SwitchRow
        on="sheet"
        first
        label={`Decorative${one ? ` (photo ${one})` : ''}: it adds nothing a visitor needs to know`}
        value={image.decorative === true}
        onChange={(on) =>
          onChange(
            on ? { ...image, decorative: true } : without(image, 'decorative'),
          )
        }
      />
    </>
  );
}
const Caption = ({
  block,
  onChange,
}: {
  block: Of<'photo'> | Of<'video'>;
  onChange: (next: StudioBlock) => void;
}) => (
  <WordsField
    label="Caption (optional)"
    value={block.caption ?? ''}
    max={L.caption}
    onChange={(caption) =>
      onChange(caption ? { ...block, caption } : without(block, 'caption'))
    }
  />
);

function PhotoForm({
  block,
  onChange,
  images,
  savePhoto,
  at,
}: FormProps<Of<'photo'>>) {
  return (
    <>
      <ImagePicker
        kind="photo"
        frame={false}
        hasImage
        tile={<Thumb imageId={block.imageId} images={images} />}
        limits={PHOTO_LIMITS}
        onSave={(picture) =>
          savePhoto(picture, (imageId) => onChange({ ...block, imageId }))
        }
      />
      <Describe
        at={at}
        image={block}
        onChange={({ alt, decorative }) =>
          onChange(
            decorative
              ? { ...block, alt, decorative }
              : { ...without(block, 'decorative'), alt },
          )
        }
      />
      <Caption block={block} onChange={onChange} />
    </>
  );
}

function GalleryForm({
  block,
  onChange,
  images,
  savePhoto,
  photoReason,
}: FormProps<Of<'gallery'>>) {
  const count = block.images.length;
  const reason =
    count >= L.galleryImages
      ? `A gallery holds ${L.galleryImages} photos.`
      : photoReason;
  const set = (i: number, next: StudioImageRef | null) =>
    onChange({
      ...block,
      images: next
        ? block.images.map((image, k) => (k === i ? next : image))
        : block.images.filter((_, k) => k !== i),
    });
  return (
    <>
      {block.images.map((image, i) => (
        <View key={`${image.imageId}-${i}`} style={styles.photo}>
          <ImagePicker
            kind="photo"
            frame={false}
            hasImage
            tile={<Thumb imageId={image.imageId} images={images} />}
            limits={`Photo ${i + 1} of ${count}.`}
            onSave={(picture) =>
              savePhoto(picture, (imageId) => set(i, { ...image, imageId }))
            }
            remove={{
              label: `Remove photo ${i + 1}`,
              onRemove: () => set(i, null),
            }}
          />
          <Describe image={image} index={i} onChange={(next) => set(i, next)} />
        </View>
      ))}
      {reason ? (
        <Hint>{reason}</Hint>
      ) : (
        <ImagePicker
          kind="photo"
          frame={false}
          hasImage={false}
          tile={null}
          limits={PHOTO_LIMITS}
          onSave={(picture) =>
            savePhoto(picture, (imageId) =>
              onChange({
                ...block,
                images: [...block.images, { imageId, alt: '' }],
              }),
            )
          }
        />
      )}
    </>
  );
}

export const videoFits = (typed: string): boolean =>
  typed.trim().length <= L.videoUrl && parseVideoLink(typed.trim()) !== null;
/** Why this isn't a video the page can show; null when it is. */
export function videoProblem(typed: string): string | null {
  const url = typed.trim();
  if (videoFits(url)) return null;
  if (url === '') return 'Paste a link to a video.';
  return /youtu|tiktok|audiomack/i.test(url)
    ? 'That link isn’t one video. Copy the link from the video’s Share button.'
    : 'We can’t show videos from that site yet. Use a YouTube, TikTok or Audiomack link.';
}

/** A video's link: put in the block once it is one the page can show. */
function VideoForm({ block, onChange, at }: FormProps<Of<'video'>>) {
  const [typed, setTyped] = useState(block.url);
  const [left, setLeft] = useState(false);
  const problem = left ? videoProblem(typed) : null;
  return (
    <>
      <Field
        ref={at('link')}
        label="Video link"
        hint="YouTube, TikTok or Audiomack. Visitors see a still from TipMe; the video loads only when they tap play."
        problem={problem}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={L.videoUrl}
        value={typed}
        onChangeText={(next) => {
          setTyped(next);
          const link = next.trim();
          if (parseVideoLink(link) && link !== block.url)
            onChange({ ...block, url: link });
        }}
        onBlur={() => setLeft(true)}
      />
      <Caption block={block} onChange={onChange} />
    </>
  );
}

function ListForm<T>({
  block,
  items,
  most,
  lead,
  full,
  put,
  form,
}: {
  block: StudioBlock;
  items: readonly T[];
  most: number;
  lead: string;
  full: string;
  put: (items: T[]) => void;
  form: (one: {
    key: string;
    item?: T;
    n: number;
    onSave: (item: T) => void;
    onRemove?: () => void;
  }) => ReactNode;
}) {
  return (
    <>
      <Hint>{lead}</Hint>
      {items.map((item, i) =>
        form({
          key: `${block.id}-${i}-${items.length}`,
          item,
          n: i + 1,
          onSave: (next) => put(items.map((x, k) => (k === i ? next : x))),
          onRemove: () => put(items.filter((_, k) => k !== i)),
        }),
      )}
      {items.length < most ? (
        form({
          key: `${block.id}-new-${items.length}`,
          n: 0,
          onSave: (next) => put([...items, next]),
        })
      ) : (
        <Hint>{full}</Hint>
      )}
    </>
  );
}

/** The form for one block, by kind (block-forms.tsx on the website). */
export function BlockForm(props: FormProps<StudioBlock>) {
  const { block, onChange, at, unsaved } = props;
  switch (block.kind) {
    case 'text':
      return <TextForm {...props} block={block} />;
    case 'quote':
      return (
        <WordsField
          ref={at('text')}
          label="Quote"
          value={block.text}
          max={L.quoteText}
          onChange={(text) => onChange({ ...block, text })}
        />
      );
    case 'photo':
      return <PhotoForm {...props} block={block} />;
    case 'gallery':
      return <GalleryForm {...props} block={block} />;
    case 'video':
      return <VideoForm {...props} block={block} />;
    case 'services':
      return (
        <ListForm
          block={block}
          items={block.items}
          most={L.services}
          lead="Prices are for information. Tips here are a gift, not a payment for a service. Your page always says so under the list."
          full={`A page shows up to ${L.services} services.`}
          put={(items) => onChange({ ...block, items })}
          form={({ key, item, n, ...rest }) => (
            <ItemForm
              key={key}
              title={item ? `Service ${n}` : 'New service'}
              initial={serviceDraft(item)}
              Fields={ServiceFields}
              read={readService}
              unsaved={unsaved}
              {...(item ? {} : { action: 'Add the service' })}
              {...rest}
            />
          )}
        />
      );
    case 'events':
      return (
        <ListForm
          block={block}
          items={block.items}
          most={L.events}
          lead="Events hide by themselves once their date has passed."
          full={`A page shows up to ${L.events} events.`}
          put={(items) => onChange({ ...block, items })}
          form={({ key, item, n, ...rest }) => (
            <ItemForm
              key={key}
              title={item ? `Event ${n}` : 'New event'}
              initial={eventDraft(item)}
              Fields={EventFields}
              read={readEvent}
              unsaved={unsaved}
              {...(item ? {} : { action: 'Add the event' })}
              {...rest}
            />
          )}
        />
      );
    case 'supporters':
      return null;
  }
}

const styles = StyleSheet.create({ photo: { marginBottom: 14 } });
