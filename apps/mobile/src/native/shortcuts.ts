import { requireOptionalNativeModule } from 'expo';

interface HomeShortcuts {
  set: (link: string, title: string) => Promise<void>;
  forget: () => Promise<void>;
}
/** Android's alone (modules/home-widgets): null on an iPhone and in the tests. */
const own = requireOptionalNativeModule<HomeShortcuts>('HomeShortcuts');

/** What holding TipMe's icon offers: My QR, Withdraw, Tips, and sharing the person's own page. */
export const shortcuts = {
  /** `link`: their page, shared without opening TipMe. `title`: what the phone's share sheet says it is. */
  set: async (link: string, title: string) => own?.set(link, title),
  forget: async () => own?.forget(),
};
