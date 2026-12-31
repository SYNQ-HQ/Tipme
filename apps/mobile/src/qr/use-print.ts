import * as Printer from 'expo-print';
import { useState } from 'react';
import { Platform } from 'react-native';
import { QR_FORMATS, QR_TENT_FORMAT } from '@/app/dashboard/qr/formats/formats';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { FREE_SHAPES } from '@/lib/redesign-qr';
import { say } from '~/ui/toast';
import { useCodeWait } from './card';
import { measuresOf, sheetHtml, type Shape, type SheetInput } from './sheet';

/** A page's own pixels in a millimetre: iOS draws the page in points, Android in CSS pixels. */
const PER_MM = (Platform.OS === 'ios' ? 72 : 96) / 25.4;
const points = (mm: number) => Math.round((mm * 72) / 25.4);

/** Print: which shape, the sheet it makes, and the phone's own printer. The same on both phones. */
export function usePrint(start: string, size: string) {
  // Print is sharper than the screen's 1024.
  const model = useQr({ start, artSize: 1400 });
  const { profile, design, art, paper, label, target } = model;
  const wait = useCodeWait(model);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shapes: readonly { id: Shape; name: string }[] = design
    ? [...QR_FORMATS, QR_TENT_FORMAT]
    : FREE_SHAPES;
  const asked = picked ?? size;
  const { id: shape, name } =
    shapes.find((one) => one.id === asked) ?? shapes[0]!;
  const { page } = measuresOf(shape);
  const sheet: SheetInput = {
    shape,
    code: design ? { picture: art.url ?? '' } : { svg: paper.svg },
    // Paper is white until a card colour is picked, in the dark look too.
    card: paper.card,
    handle: profile.handle,
    name: profile.displayName,
    role: profile.role ?? null,
    label,
    lettered: model.lettered,
  };
  const print = async () => {
    if (busy || wait) return;
    setBusy(true);
    try {
      await Printer.printAsync({
        html: sheetHtml(sheet, PER_MM),
        width: points(page[0]),
        height: points(page[1]),
      });
    } catch (error) {
      // iOS says this when the person closes the printer without printing.
      if ((error as { code?: string }).code !== 'ERR_PRINT_INCOMPLETE')
        say('We couldn’t open the printer. Please try again.');
    }
    setBusy(false);
  };
  return {
    model,
    wait,
    busy,
    shapes,
    shape,
    name,
    setShape: setPicked,
    page,
    /** The sheet as a page to look at, this many pixels to the millimetre. */
    html: (scale: number) => sheetHtml(sheet, scale),
    print,
    /** Where its design is changed. */
    styleHref: `/dashboard/qr${target ? `?c=${target}` : ''}`,
  };
}
