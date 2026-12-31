import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Platform, PixelRatio } from 'react-native';
import type { PATHS } from './icon-paths';

type Symbol = Extract<SymbolViewProps['name'], string>;
const newer = Number.parseInt(String(Platform.Version), 10) >= 17;

/** Every icon of the app as the iPhone draws it: Apple's own symbols, which only an Apple app may use. */
const SYMBOLS = {
  home: 'house.fill',
  tips: 'heart.fill',
  earn: 'chart.bar.fill',
  withdraw: 'building.columns.fill',
  camp: 'link',
  qr: 'qrcode',
  page: 'person.text.rectangle.fill',
  set: 'gearshape.fill',
  news: 'sparkles',
  help: 'questionmark.circle',
  bell: 'bell.fill',
  eye: 'eye.fill',
  eyeOff: 'eye.slash.fill',
  copy: 'doc.on.doc',
  share: 'square.and.arrow.up',
  chev: 'chevron.right',
  x: 'xmark',
  more: 'ellipsis',
  lock: 'lock.fill',
  bank: 'building.columns.fill',
  clock: 'clock',
  shield: 'checkmark.shield.fill',
  star: 'star.fill',
  cal: 'calendar',
  sun: 'sun.max.fill',
  moon: 'moon.fill',
  user2: 'person.2.fill',
  check: 'checkmark',
  sound: 'speaker.wave.2.fill',
  soundOff: 'speaker.slash.fill',
  info: 'info.circle.fill',
  warn: 'exclamationmark.circle.fill',
  plus: 'plus',
  code: 'chevron.left.forwardslash.chevron.right',
  pause: 'pause.circle',
  phone: 'iphone',
  pad: 'ipad',
  down: 'arrow.down.to.line',
  camera: 'camera',
  undo: 'arrow.uturn.backward',
  pen: 'pencil',
  out: 'arrow.up.forward.square',
  doc: 'doc.text',
  print: 'printer',
  search: 'magnifyingglass',
  // The iPhone's drawings alone.
  person: 'person.fill',
  shop: newer ? 'storefront.fill' : 'bag.fill',
  photo: 'photo',
  trash: 'trash',
  flag: 'flag',
  filter: 'line.3.horizontal.decrease',
  updown: 'chevron.up.chevron.down',
  grip: 'line.3.horizontal',
  text: 'textformat',
  gallery: 'photo.on.rectangle',
  video: 'play.rectangle',
  tag: 'tag',
  quote: 'quote.opening',
  offline: 'wifi.slash',
  done: 'checkmark.circle.fill',
  box: 'arrow.down.doc.fill',
  mail: 'envelope.fill',
  key: 'key.fill',
  web: 'globe',
  back: 'chevron.left',
  clear: 'xmark.circle.fill',
  side: 'sidebar.left',
  delete: 'delete.left',
  face: 'faceid',
  touch: 'touchid',
  look: 'circle.righthalf.filled',
} as const satisfies Record<keyof typeof PATHS, Symbol> &
  Record<string, Symbol>;

export type IconName = keyof typeof SYMBOLS;
/** The symbol by its own name, for the phone's own bars and menus. */
export const symbol = (name: IconName): Symbol => SYMBOLS[name];

/** Decoration always: the words beside it, or the button's label, say what it is. It grows with the words. */
export function Icon({
  name,
  size = 20,
  color,
  width = 2,
  flip = false,
}: {
  name: IconName;
  size?: number;
  color: string;
  /** Heavier for a tick or an arrow: 3. */
  width?: number;
  flip?: boolean;
}) {
  const grown = Math.round(
    size * Math.min(Math.max(PixelRatio.getFontScale(), 1), 1.5),
  );
  return (
    <SymbolView
      name={SYMBOLS[flip && name === 'chev' ? 'back' : name]}
      size={grown}
      tintColor={color}
      weight={width >= 3 ? 'bold' : width >= 2.5 ? 'semibold' : 'medium'}
      resizeMode="scaleAspectFit"
      accessibilityElementsHidden
    />
  );
}
