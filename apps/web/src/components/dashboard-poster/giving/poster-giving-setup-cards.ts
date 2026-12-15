import type { JSX } from 'react';
import type {
  SECTION_TITLES,
  SectionHandles,
} from '@/app/dashboard/giving/giving-shell';
import { PosterCodeList } from './poster-giving-code-list';
import { PosterLook } from './poster-giving-look';
import { PosterSettings } from './poster-giving-settings';

// The "Set up." rows on the poster Giving home that have their own poster body (the Giving board's
// G11–G21). A row named here opens its poster body; any other opens today's section, unchanged.
// Who sees each row is still today's section list (SECTIONS). One line each, alphabetical: a new
// screen adds its own file beside this one and one line here.
export const POSTER_SETUP_CARDS: Partial<
  Record<keyof typeof SECTION_TITLES, (props: SectionHandles) => JSX.Element>
> = {
  codes: PosterCodeList,
  look: PosterLook,
  settings: PosterSettings,
};
