import * as ImagePickerModule from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { CoverFrames } from '@tipme/contracts';
import { Button } from '~/ui/press';
import { Problem, Chips } from '~/ui/parts';
import { Sheet } from '~/ui/sheet';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import {
  cropRect,
  followView,
  frameRect,
  imagePlacement,
  initialView,
  MAX_ZOOM,
  MIN_ZOOM,
  outputSize,
  panBy,
  PHONE_ASPECT,
  zoomTo,
  type CropView,
  type Size,
} from '@web/lib/image-crop';
import {
  photoErrors,
  pickerFailure,
  type PickerOutcome,
} from '@web/lib/photo-errors';

// The website's one picture picker (components/image-picker), as a phone does it: the phone's own photo
// chooser, then the same position step (the rules are lib/image-crop.ts) moved with a finger and two.
// Nothing is sent until Save, and the server still re-encodes whatever arrives.
export type PickerKind = 'photo' | 'logo' | 'cover';
export type PickerFraming = { original: Blob; frames: CoverFrames };
export const PHONE_FRAME_HINT =
  'Phones show this frame on Stage, Horizon, Creator and Professional.';
export type CoverShape = 'wide' | 'phone';
export type ImagePickerHandle = {
  choose(shape?: CoverShape): void;
  open(file: File): void;
};
export { pickerFailure, type PickerOutcome };

const WORDS = {
  photo: {
    choose: 'Choose a photo',
    change: 'Change photo',
    saving: 'Saving your photo…',
    frame: 'Photo position',
  },
  logo: {
    choose: 'Choose a logo',
    change: 'Change logo',
    saving: 'Saving your logo…',
    frame: 'Logo position',
  },
  cover: {
    choose: 'Upload a cover',
    change: 'Change cover',
    saving: 'Saving your cover…',
    frame: 'Cover position',
  },
} as const;
const ASPECT: Record<PickerKind, number> = {
  photo: 1,
  logo: 1,
  cover: 2240 / 600,
};
const OUTPUT_MAX: Record<PickerKind, number> = {
  photo: 1024,
  logo: 1024,
  cover: 2240,
};
const ZOOM_STEP = 0.25;

type Chosen = { uri: string; size: Size; type: string };
const blobAt = async (uri: string): Promise<Blob> => (await fetch(uri)).blob();

/** The chosen part of the picture at the size sent. */
async function renderCrop(
  chosen: Chosen,
  kind: PickerKind,
  view: CropView,
  alpha: boolean,
): Promise<Blob> {
  const rect = cropRect(chosen.size, ASPECT[kind], view);
  const out = outputSize(rect, OUTPUT_MAX[kind]);
  const made = await ImageManipulator.manipulate(chosen.uri)
    .crop({
      originX: rect.x,
      originY: rect.y,
      width: rect.width,
      height: rect.height,
    })
    .resize(out)
    .renderAsync();
  const saved = await made.saveAsync(
    alpha
      ? { format: SaveFormat.PNG }
      : { format: SaveFormat.JPEG, compress: 0.92 },
  );
  return blobAt(saved.uri);
}

export function PickerInitials({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .map((part) => Array.from(part)[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <View
      accessible
      accessibilityLabel={`Your initials, ${initials}`}
      style={styles.initials}
    >
      <Txt kind="figure" color={BRAND.white}>
        {initials}
      </Txt>
    </View>
  );
}

export function ImagePicker({
  kind,
  hasImage,
  tile,
  limits,
  onSave,
  remove,
  status = '',
  error: outsideError = '',
  disabled = false,
  keepAlpha = false,
  frame: framed = true,
  phoneFrame = false,
  handleRef,
  onActiveChange,
}: {
  kind: PickerKind;
  hasImage: boolean;
  tile: ReactNode;
  limits: string;
  onSave: (picture: Blob, framing?: PickerFraming) => Promise<PickerOutcome>;
  remove?: { label: string; onRemove: () => void };
  status?: string;
  error?: string;
  disabled?: boolean;
  keepAlpha?: boolean;
  frame?: boolean;
  phoneFrame?: boolean;
  buttonRef?: RefObject<unknown>;
  handleRef?: RefObject<ImagePickerHandle | null>;
  onActiveChange?(active: boolean): void;
}) {
  const t = useTheme();
  const says = WORDS[kind];
  const twoFrames = kind === 'cover' && phoneFrame;
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState<CropView>(initialView);
  const [phone, setPhone] = useState<CropView | null>(null);
  const [shape, setShape] = useState<CoverShape>('wide');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [again, setAgain] = useState<{
    blob: Blob;
    framing?: PickerFraming;
  } | null>(null);
  const active = open || saving;
  const tell = useRef(onActiveChange);
  useEffect(() => {
    tell.current = onActiveChange;
  });
  useEffect(() => tell.current?.(active), [active]);
  useEffect(() => () => tell.current?.(false), []);

  const send = async (blob: Blob, framing?: PickerFraming) => {
    setSaving(true);
    setError('');
    setAgain(null);
    const outcome = await onSave(blob, framing);
    setSaving(false);
    if (outcome.ok) return;
    setError(outcome.message);
    if (outcome.retry) setAgain({ blob, ...(framing ? { framing } : {}) });
  };

  const choose = async (start: CoverShape = 'wide') => {
    if (disabled || saving || open) return;
    setError('');
    setAgain(null);
    try {
      const picked = await ImagePickerModule.launchImageLibraryAsync({
        mediaTypes: ['images'],
        // JPEG whatever the phone keeps (HEIC), and upright.
        quality: 0.95,
        exif: false,
        preferredAssetRepresentationMode:
          ImagePickerModule.UIImagePickerPreferredAssetRepresentationMode
            .Compatible,
      });
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset) return;
      const next = {
        uri: asset.uri,
        size: { width: asset.width, height: asset.height },
        type: asset.mimeType ?? 'image/jpeg',
      };
      if (!framed) return void send(await blobAt(asset.uri));
      setWide(initialView());
      setPhone(null);
      setShape(twoFrames ? start : 'wide');
      setChosen(next);
      setOpen(true);
    } catch {
      setError(photoErrors['INVALID_IMAGE']!);
    }
  };
  useImperativeHandle(handleRef, () => ({
    choose: (start) => void choose(start),
    // A file dropped or chosen elsewhere is a desktop thing.
    open: () => undefined,
  }));

  const save = async () => {
    if (!chosen) return;
    setOpen(false);
    setSaving(true);
    try {
      const blob = await renderCrop(
        chosen,
        kind,
        wide,
        keepAlpha && chosen.type === 'image/png',
      );
      const framing = twoFrames
        ? {
            original: await blobAt(chosen.uri),
            frames: {
              wide: frameRect(chosen.size, ASPECT.cover, wide),
              tall: frameRect(
                chosen.size,
                PHONE_ASPECT,
                phone ?? followView(wide, chosen.size),
              ),
            },
          }
        : undefined;
      await send(blob, framing);
    } catch {
      setSaving(false);
      setError('We couldn’t prepare that picture. Please try another.');
    }
  };

  const onPhone = twoFrames && shape === 'phone';
  const view =
    chosen && onPhone ? (phone ?? followView(wide, chosen.size)) : wide;
  const setView = onPhone ? setPhone : setWide;
  const shownError = error || outsideError;
  return (
    <View style={styles.picker}>
      <View style={styles.now}>
        {tile}
        <View style={styles.acts}>
          <Button
            label={saving ? says.saving : hasImage ? says.change : says.choose}
            kind="quiet"
            small
            busy={saving}
            disabled={disabled}
            onPress={() => void choose()}
          />
          {remove && hasImage && !saving && (
            <Button
              label={remove.label}
              kind="quiet"
              small
              disabled={disabled}
              onPress={remove.onRemove}
            />
          )}
        </View>
      </View>
      <Txt kind="tiny" color={t.sheetQuiet}>
        {limits}
      </Txt>
      <Problem>{shownError}</Problem>
      {again && (
        <Button
          label="Try again"
          kind="black"
          small
          onPress={() => void send(again.blob, again.framing)}
        />
      )}
      {status ? (
        <Txt
          kind="small"
          weight={600}
          color={t.sheetInk}
          accessibilityLiveRegion="polite"
        >
          {status}
        </Txt>
      ) : null}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={says.frame}
        footer={
          <Button label="Save" kind="black" full onPress={() => void save()} />
        }
      >
        {twoFrames && (
          <Chips
            label="Which frame"
            on="sheet"
            fill
            value={shape}
            onChange={setShape}
            options={[
              { id: 'wide', label: 'Wide' },
              { id: 'phone', label: 'On phones' },
            ]}
          />
        )}
        {chosen && (
          <Framed
            key={shape}
            chosen={chosen}
            aspect={onPhone ? PHONE_ASPECT : ASPECT[kind]}
            round={kind === 'photo'}
            view={view}
            onView={setView}
          />
        )}
        <Txt kind="tiny" color={t.sheetQuiet} center>
          {onPhone
            ? PHONE_FRAME_HINT
            : 'Move it with a finger. Pinch, or use the buttons, to zoom.'}
        </Txt>
        {chosen && (
          <View style={styles.zoom}>
            {([-1, 1] as const).map((way) => (
              <Button
                key={way}
                label={way < 0 ? 'Smaller' : 'Bigger'}
                kind="quiet"
                small
                disabled={
                  way < 0 ? view.zoom <= MIN_ZOOM : view.zoom >= MAX_ZOOM
                }
                onPress={() =>
                  setView(
                    zoomTo(
                      chosen.size,
                      onPhone ? PHONE_ASPECT : ASPECT[kind],
                      view,
                      view.zoom + way * ZOOM_STEP,
                    ),
                  )
                }
              />
            ))}
          </View>
        )}
      </Sheet>
    </View>
  );
}

/** The picture under its frame. It is moved by the same rules that later cut it, so what's seen is what's saved. */
function Framed({
  chosen,
  aspect,
  round,
  view,
  onView,
}: {
  chosen: Chosen;
  aspect: number;
  round: boolean;
  view: CropView;
  onView: (view: CropView) => void;
}) {
  const [box, setBox] = useState({ width: 1, height: 1 });
  const at = useSharedValue({ x: 0, y: 0 });
  const zoomFrom = useSharedValue(1);
  const move = (dx: number, dy: number) =>
    onView(panBy(chosen.size, aspect, view, dx / box.width, dy / box.height));
  const zoom = (next: number) =>
    onView(zoomTo(chosen.size, aspect, view, next));
  const pan = Gesture.Pan()
    .onStart(() => at.set({ x: 0, y: 0 }))
    .onChange((e) => {
      scheduleOnRN(move, e.changeX, e.changeY);
    });
  const pinch = Gesture.Pinch()
    .onStart(() => zoomFrom.set(view.zoom))
    .onUpdate((e) => {
      scheduleOnRN(zoom, zoomFrom.get() * e.scale);
    });
  const put = imagePlacement(chosen.size, aspect, view);
  return (
    <GestureDetector gesture={Gesture.Simultaneous(pan, pinch)}>
      <View
        accessible
        accessibilityLabel="The part of the picture that will show"
        onLayout={(e) => setBox(e.nativeEvent.layout)}
        style={[
          styles.frame,
          { aspectRatio: aspect },
          aspect < 1 ? styles.tall : null,
          round ? styles.round : null,
        ]}
      >
        <Image
          source={{ uri: chosen.uri }}
          style={{
            position: 'absolute',
            left: `${put.left}%`,
            top: `${put.top}%`,
            width: `${put.width}%`,
            height: `${put.height}%`,
          }}
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  picker: { gap: 8, marginTop: 12 },
  now: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 14,
  },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  initials: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.purple,
  },
  frame: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: 20,
    backgroundColor: '#0b0b0b22',
    marginVertical: 12,
    alignSelf: 'center',
  },
  tall: { width: '70%' },
  round: { borderRadius: 999, width: '80%' },
  zoom: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
  },
});
