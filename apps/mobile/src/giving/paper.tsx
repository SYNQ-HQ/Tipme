import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingDocumentType } from '@tipme/contracts';
import { dataAddress } from '~/qr/art';
import { Icon } from '~/ui/icon';
import { Problem } from '~/ui/parts';
import { Press, TextButton } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';

/** What the shared form takes from a browser's file input: a file with its name, type and size. */
type Picked = globalThis.File;
const asPicked = (file: File) => file as unknown as Picked;

/** Null when they chose nothing. A phone's own picture format isn't one TipMe takes, so it is made a JPEG. */
export async function pickPhoto(): Promise<Picked | null> {
  const picked = await launchImageLibraryAsync({
    mediaTypes: ['images'],
    exif: false,
  });
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return null;
  const drawn = await ImageManipulator.manipulate(asset.uri).renderAsync();
  const { uri } = await drawn.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.85,
  });
  return asPicked(new File(uri));
}
export async function pickFile(
  types: readonly string[],
): Promise<Picked | null> {
  const picked = await File.pickFileAsync({ mimeTypes: [...types] });
  return picked.canceled ? null : asPicked(picked.result);
}

const onPhone = (blob: Blob): File | null =>
  blob instanceof File ? blob : null;

/** A private paper's bytes as something a picture can show: never left on the phone. */
export function useFace(blob: Blob | null): string | null {
  const [read, setRead] = useState<{ blob: Blob; address: string }>();
  const own = blob && onPhone(blob);
  useEffect(() => {
    if (!blob || onPhone(blob)) return;
    let live = true;
    dataAddress(blob).then(
      (address) => live && setRead({ blob, address }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [blob]);
  if (own) return own.uri;
  return read && read.blob === blob ? read.address : null;
}

/** Opens a paper in the phone's own viewer. That needs a file, which goes when the screen does. */
export function useViewer() {
  const made = useRef<File | null>(null);
  const forget = () => {
    if (made.current?.exists) made.current.delete();
    made.current = null;
  };
  useEffect(
    () => () => {
      if (made.current?.exists) made.current.delete();
    },
    [],
  );
  return async (blob: Blob, type: GivingDocumentType) => {
    try {
      let file = onPhone(blob);
      if (!file) {
        forget();
        const address = await dataAddress(blob);
        file = new File(
          Paths.cache,
          `paper.${type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : 'jpg'}`,
        );
        file.create({ overwrite: true });
        file.write(address.slice(address.indexOf(',') + 1), {
          encoding: 'base64',
        });
        made.current = file;
      }
      await file.preview();
    } catch {
      say('We couldn’t open it. Please try again.');
    }
  };
}

/** One paper: its picture, its name, and the way to open it in full once it has loaded. */
export function Paper({
  title,
  line,
  type,
  blob,
  first = false,
  problem,
  onRetry,
  children,
}: {
  title: string;
  line?: string;
  type?: GivingDocumentType;
  blob: Blob | null;
  first?: boolean;
  problem?: string;
  /** It is saved, but couldn't be loaded to look at. */
  onRetry?: () => void;
  /** What can be done with it. */
  children?: ReactNode;
}) {
  const t = useTheme();
  const picture = type !== undefined && type !== 'application/pdf';
  const face = useFace(picture ? blob : null);
  const view = useViewer();
  return (
    <View
      style={[
        styles.paper,
        first ? null : { borderTopWidth: 1, borderTopColor: t.sheetLine },
      ]}
    >
      <Press
        give={1}
        disabled={!blob || !type}
        accessibilityRole={blob ? 'button' : 'text'}
        accessibilityLabel={[title, line].filter(Boolean).join(', ')}
        accessibilityHint={blob ? 'Opens it in full' : undefined}
        onPress={() => blob && type && void view(blob, type)}
        style={styles.open}
      >
        {face ? (
          <Image source={face} style={styles.face} contentFit="cover" />
        ) : (
          <View
            style={[
              styles.face,
              styles.middle,
              { backgroundColor: type ? BRAND.lilac : t.sheetTile },
            ]}
          >
            <Icon
              name="doc"
              size={22}
              color={type ? BRAND.purple : t.sheetQuiet}
            />
          </View>
        )}
        <View style={styles.words}>
          <Txt kind="strong" color={t.sheetInk}>
            {title}
          </Txt>
          {line && (
            <Txt kind="tiny" color={t.sheetQuiet}>
              {line}
            </Txt>
          )}
        </View>
        {blob && !children && (
          <Icon name="chev" size={18} color={t.sheetQuiet} />
        )}
      </Press>
      {children}
      {onRetry && (
        <>
          <Problem>We have it, but it didn’t load here.</Problem>
          <TextButton
            label="Load it again"
            onPress={onRetry}
            color={t.sheetLink}
          />
        </>
      )}
      <Problem>{problem}</Problem>
    </View>
  );
}

const styles = StyleSheet.create({
  paper: { paddingVertical: 12, gap: 8 },
  open: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52 },
  face: { width: 44, height: 52, borderRadius: 10 },
  middle: { alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, minWidth: 0 },
});
