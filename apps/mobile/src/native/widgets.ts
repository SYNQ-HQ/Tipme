import { requireOptionalNativeModule } from 'expo';
import { API_ORIGIN } from './config';

interface HomeWidgets {
  refresh: (api: string, hidden: boolean) => Promise<void>;
  code: (picture: string) => Promise<void>;
  forget: () => Promise<void>;
}
/** Null in the tests, and in an app built before it had one. */
const own = requireOptionalNativeModule<HomeWidgets>('HomeWidgets');

/** What the Home Screen's widgets have to show (modules/home-widgets, ADR-0023). */
export const widgets = {
  /** Reads the day again for them; `hidden` leaves every amount out. */
  refresh: async (hidden: boolean) => own?.refresh(API_ORIGIN, hidden),
  /** The person's own code: a picture's address, or a picture written as one. */
  code: async (picture: string) => own?.code(picture),
  forget: async () => own?.forget(),
};
