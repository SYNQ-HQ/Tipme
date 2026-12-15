import type { JSX } from 'react';
import type {
  SECTION_TITLES,
  SectionHandles,
} from '@/app/dashboard/giving/giving-shell';
import { PosterBank } from './poster-giving-bank';
import { PosterCodeList } from './poster-giving-code-list';
import { PosterLook } from './poster-giving-look';
import { PosterPlan } from './poster-giving-plan';
import { PosterRoute } from './poster-giving-route';
import { PosterSettings } from './poster-giving-settings';
import { PosterVerification } from './poster-giving-verification';

// The "Set up." rows on the poster Giving home that have their own poster body (the Giving board's
// G11–G21). A row named here opens its poster body; any other opens today's section, unchanged.
// Who sees each row is still today's section list (SECTIONS). One line each, alphabetical: a new
// screen adds its own file beside this one and one line here.
export const POSTER_SETUP_CARDS: Partial<
  Record<keyof typeof SECTION_TITLES, (props: SectionHandles) => JSX.Element>
> = {
  bank: PosterBank,
  codes: PosterCodeList,
  look: PosterLook,
  plan: PosterPlan,
  route: PosterRoute,
  settings: PosterSettings,
  verification: PosterVerification,
};
