import {
  checkDesign,
  defaultStudioDocument,
  parseVideoLink,
  resolveStudio,
  type CoverDesignChoice,
  type MyProfile,
  type MyStudio,
  type StudioCheckContext,
  type StudioDocument,
  type StudioDraftCover,
} from '@tipme/contracts';
import { answerFrom, type DemoAnswer, type DemoPart } from '../answer';
import { settings } from './settings';
import { onRecord } from './tips';

/** Dates sent back by the app are of today; the demo keeps them as recorded, and moves them on again. */
const day = (date: string) => onRecord(`${date}T00:00:00.000Z`).slice(0, 10);
const asRecorded = (doc: StudioDocument): StudioDocument => ({
  ...doc,
  blocks: doc.blocks.map((block) =>
    block.kind === 'events'
      ? {
          ...block,
          items: block.items.map((one) => ({ ...one, date: day(one.date) })),
        }
      : block,
  ),
});

const PUBLISHED: StudioDocument = {
  ...defaultStudioDocument(),
  style: 'linen',
  blocks: [
    { id: 'aboutme1', kind: 'text', variant: 'heading', text: 'What I do' },
    {
      id: 'aboutme2',
      kind: 'text',
      variant: 'paragraph',
      text: 'Bridal hair and make-up in Yaba, and anywhere your aunties are gathering.',
    },
  ],
};
/** What Adaeze has changed since: a colour, her prices, a fair and kind words. */
const DRAFT: StudioDocument = {
  ...PUBLISHED,
  accent: 'rose',
  blocks: [
    ...PUBLISHED.blocks,
    {
      id: 'services',
      kind: 'services',
      items: [
        {
          name: 'Bridal trial',
          detail: 'Hair and make-up, about two hours',
          priceMinor: '3500000',
        },
        { name: 'Wedding day', priceMinor: '15000000', from: true },
      ],
    },
    {
      id: 'fairdate',
      kind: 'events',
      items: [
        {
          date: '2027-02-13',
          time: '10:00',
          title: 'Bridal fair',
          place: 'Landmark, Victoria Island',
        },
      ],
    },
    {
      id: 'kindword',
      kind: 'quote',
      text: 'She calmed me down before she even opened her bag.',
    },
  ],
};

type Kept = {
  draft: StudioDocument;
  published: StudioDocument | null;
  rev: number;
  publishedAt: string | null;
  draftCover: StudioDraftCover;
};
const START: Kept = {
  draft: DRAFT,
  published: PUBLISHED,
  rev: 6,
  publishedAt: '2026-12-19T15:10:00.000Z',
  draftCover: null,
};
let now = START;

/** Her page as Settings has it, which keeps it. */
async function page(path: string, init?: RequestInit): Promise<MyProfile> {
  const { response } = await answerFrom([settings], path, init);
  return ((await response.json()) as { data: MyProfile }).data;
}
async function studio(): Promise<MyStudio> {
  const profile = await page('/v1/me/profile');
  const chosen =
    now.draftCover?.action === 'design'
      ? now.draftCover.choice
      : profile.coverChoice;
  const context: StudioCheckContext = {
    images: {},
    videos: Object.fromEntries(
      now.draft.blocks.flatMap((block) =>
        block.kind === 'video' && parseVideoLink(block.url)
          ? [[block.url, 'unknown' as const]]
          : [],
      ),
    ),
    profile: {
      name: profile.displayName,
      bio: Boolean(profile.bio),
      links: profile.links?.length ?? 0,
    },
    plan: 'pro',
    coverKind: chosen?.animation
      ? 'animated'
      : chosen?.design
        ? 'design'
        : 'automatic',
    hasAvatar: false,
  };
  return {
    ...now,
    check: checkDesign(now.draft, context),
    context,
    images: [],
    access: 'edit',
    plan: 'pro',
    photoAccent: null,
    coverFraming: null,
    liveCoverChangedAt: null,
  };
}
const keep = async (change: Partial<Kept>): Promise<DemoAnswer> => {
  now = { ...now, ...change };
  return { data: await studio() };
};
const STALE: DemoAnswer = {
  status: 409,
  error: { code: 'STUDIO_DRAFT_STALE' },
};

/** Adaeze designing her page. A photo can't be sent from the demo: there is nowhere to keep it. */
export const studioPart: DemoPart = {
  routes: [
    ['GET', /^\/v1\/me\/studio$/, async () => ({ data: await studio() })],
    [
      'PUT',
      /^\/v1\/me\/studio\/draft$/,
      ({ body }) =>
        body.rev === now.rev
          ? keep({
              draft: asRecorded(body.draft as StudioDocument),
              rev: now.rev + 1,
            })
          : STALE,
    ],
    [
      'DELETE',
      /^\/v1\/me\/studio\/draft$/,
      () =>
        keep({
          draft: now.published ?? defaultStudioDocument(),
          rev: now.rev + 1,
          draftCover: null,
        }),
    ],
    [
      'POST',
      /^\/v1\/me\/studio\/publish$/,
      async ({ body }) => {
        if (body.rev !== now.rev) return STALE;
        const { issues } = (await studio()).check;
        if (issues.length)
          return {
            status: 422,
            error: { code: 'STUDIO_DESIGN_CHECK_FAILED', issues },
          };
        if (now.draftCover?.action === 'design')
          await page('/v1/me/cover-design', {
            method: 'PUT',
            body: JSON.stringify(now.draftCover.choice),
          });
        const at = onRecord(new Date());
        return keep({
          draftCover: null,
          published: resolveStudio(now.draft, at.slice(0, 10)),
          rev: now.rev + 1,
          publishedAt: at,
        });
      },
    ],
    [
      'PUT',
      /^\/v1\/me\/studio\/cover-design$/,
      ({ body }) => {
        const choice = body as unknown as CoverDesignChoice;
        return keep({
          draftCover: {
            action: 'design',
            createdAt: onRecord(new Date()),
            choice: {
              design: choice.design ?? null,
              colour: choice.colour ?? null,
              animation: choice.animation ?? null,
              motion: choice.motion ?? null,
            },
          },
        });
      },
    ],
    ['DELETE', /^\/v1\/me\/studio\/cover$/, () => keep({ draftCover: null })],
  ],
  reset: () => {
    now = START;
  },
};
