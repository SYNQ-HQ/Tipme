import { requireOptionalNativeModule } from 'expo';

/** One thing in the iPad's menu bar (modules/menu-bar), with its shortcut: the letter pressed with ⌘. */
export interface MenuEntry {
  id: string;
  title: string;
  /** Which menu: TipMe's own, File, Edit, or the two parts of View. */
  part: 'settings' | 'file' | 'edit' | 'places' | 'view';
  key?: string;
  off?: boolean;
}
interface MenuBar {
  show: (entries: readonly MenuEntry[]) => Promise<void>;
  addListener: (
    name: 'onChoose',
    heard: (event: { id: string }) => void,
  ) => { remove: () => void };
}
/** Null in the tests, and in an app built before it had one. */
const bar = requireOptionalNativeModule<MenuBar>('MenuBar');

export const showMenus = (entries: readonly MenuEntry[]): void =>
  void bar?.show(entries).catch(() => undefined);

export function onMenu(run: (id: string) => void): () => void {
  const heard = bar?.addListener('onChoose', ({ id }) => run(id));
  return () => heard?.remove();
}
