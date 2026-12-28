import type {
  MyInvitation,
  MyInvitations,
  MyMembership,
  MySharedTips,
  ShareAgreementView,
  WorkNoteView,
} from '@tipme/contracts';
import type { DemoPart } from '../answer';
import recorded from '../data/me.json';
import {
  ADAEZE,
  BUSINESS,
  changePerson,
  change,
  dateOnRecord,
  DAY,
  mama,
  newId,
  newShare,
  noteDate,
  NOT_FOUND,
  NOTHING,
  setShare,
  shift,
} from './business';
import { onRecord } from './tips';

// Where Adaeze works in the demo: the business she runs, and a made-up one that invites her.

const ROLES = recorded['/v1/me/business-roles'].data;
const HERE = recorded['/v1/me/work'].data[0] as MyMembership;
const GRILL = {
  id: 'b0000000-0000-4000-8000-000000000001',
  name: 'Ikoyi Grill House',
};
const PLACE = {
  id: 'b0000000-0000-4000-8000-000000000002',
  name: 'Awolowo Road',
  slug: 'awolowo',
};

const invitation = (): MyInvitation => ({
  id: 'b0000000-0000-4000-8000-000000000003',
  businessId: GRILL.id,
  businessName: GRILL.name,
  locationName: PLACE.name,
  kind: 'staff',
  verified: true,
  expiresAt: onRecord(Date.now() + 6 * DAY),
});
const fresh = () => ({
  invitations: [invitation()],
  blocked: [] as MyInvitations['blocked'],
  /** Accepted: a second place. */
  grill: null as MyMembership | null,
});
let mine = fresh();

const adaeze = () => mama.people.find((one) => one.id === ADAEZE);
function atMama(): MyMembership | null {
  const me = adaeze();
  if (!me) return null;
  return {
    ...HERE,
    shownName: me.name,
    showPhoto: me.photo,
    shareAmounts: me.sharesAmounts,
    onShift: me.onSince !== null,
    ...(me.onSince === null ? {} : { shiftStartedAt: onRecord(me.onSince) }),
  };
}
const places = () =>
  [atMama(), mine.grill].filter((one): one is MyMembership => one !== null);

function agreement(): ShareAgreementView[] {
  const share = adaeze() && mama.shares.get(ADAEZE);
  return share
    ? [
        {
          agreementId: share.id,
          memberId: ADAEZE,
          businessName: BUSINESS.name,
          youKeepPercent: 100 - share.percent,
          startsOn: dateOnRecord(share.startsOn),
          state: share.state,
          proposedBy: share.by,
        },
      ]
    : [];
}
const notes = (): WorkNoteView[] =>
  mama.notes
    .filter((note) => note.who === ADAEZE)
    .map((note) => ({
      tipId: note.id,
      shownName: adaeze()?.name ?? 'Adaeze',
      date: noteDate(note),
      tags: note.tags,
      body: note.body,
      reported: note.reported,
      memberId: ADAEZE,
      business: BUSINESS.name,
      location: HERE.location.name,
      left: adaeze() === undefined,
      canReport: !note.reported,
    }));

const ANY = '([0-9a-f-]+)';
const under = (rest: string) => new RegExp(`^/v1/me/work${rest}$`);
const answered = (id: unknown) => {
  mine = {
    ...mine,
    invitations: mine.invitations.filter((one) => one.id !== id),
  };
};

export const work: DemoPart = {
  routes: [
    [
      'GET',
      /^\/v1\/me\/business-roles$/,
      () => ({
        data: {
          ...ROLES,
          works: places().map((place) => ({
            memberId: place.memberId,
            businessName: place.business.name,
            locationName: place.location.name,
            logoPath: null,
          })),
          invitations: mine.invitations.length,
        },
      }),
    ],
    ['GET', under(''), () => ({ data: places() })],
    [
      'GET',
      under('/invitations'),
      () => ({
        data: { invitations: mine.invitations, blocked: mine.blocked },
      }),
    ],
    [
      'POST',
      under('/invitations/accept'),
      ({ body }) => {
        if (!mine.invitations.some((one) => one.id === body.invitationId))
          return { status: 404, error: { code: 'INVITATION_INVALID' } };
        answered(body.invitationId);
        const grill: MyMembership = {
          ...HERE,
          memberId: newId(),
          business: { ...GRILL, slug: 'ikoyi-grill', status: 'verified' },
          location: PLACE,
          shareAmounts: false,
          onShift: false,
          staffCodePath: '/b/ikoyi-grill/awolowo/adaeze',
        };
        mine = { ...mine, grill };
        return { data: { kind: 'staff', membership: grill } };
      },
    ],
    [
      'POST',
      under('/invitations/decline'),
      ({ body }) => {
        answered(body.invitationId);
        return NOTHING;
      },
    ],
    [
      'PUT',
      under(`/invitation-blocks/${ANY}`),
      ({ body }) => {
        mine = body.blocked
          ? {
              ...mine,
              invitations: [],
              blocked: [{ businessId: GRILL.id, name: GRILL.name }],
            }
          : { ...mine, invitations: [invitation()], blocked: [] };
        return NOTHING;
      },
    ],

    ['GET', under('/notes'), () => ({ data: notes() })],
    [
      'POST',
      under(`/notes/${ANY}/report`),
      ({ match }) => {
        change({
          notes: mama.notes.map((note) =>
            note.id === match[1] ? { ...note, reported: true } : note,
          ),
        });
        return NOTHING;
      },
    ],
    ['GET', under('/shares'), () => ({ data: agreement() })],
    ['GET', under('/shared'), () => ({ data: [] satisfies MySharedTips[] })],
    [
      'POST',
      under(`/shares/${ANY}/(accept|decline|counter)`),
      ({ match, body }) => {
        const share = mama.shares.get(ADAEZE);
        if (!share || share.id !== match[1] || share.state !== 'proposed')
          return { status: 409, error: { code: 'SHARE_NOT_OPEN' } };
        if (match[2] === 'accept')
          setShare(ADAEZE, { ...share, state: 'scheduled' });
        else if (match[2] === 'decline') setShare(ADAEZE, null);
        else
          setShare(ADAEZE, newShare(Number(body.businessBps) / 100, 'member'));
        return { data: agreement()[0] ?? null };
      },
    ],

    [
      'POST',
      under(`/${ANY}/shift/(start|end)`),
      ({ match }) => {
        const on = match[2] === 'start';
        if (match[1] === ADAEZE) return shift(ADAEZE, on);
        if (!mine.grill) return NOT_FOUND;
        const startedAt = onRecord(new Date());
        mine = {
          ...mine,
          grill: {
            ...mine.grill,
            onShift: on,
            shiftStartedAt: on ? startedAt : undefined,
          },
        };
        return { data: { onShift: on, ...(on ? { startedAt } : {}) } };
      },
    ],
    [
      'PATCH',
      under(`/${ANY}/share-amounts`),
      ({ match, body }) => {
        const shareAmounts = body.share === true;
        if (match[1] === ADAEZE)
          changePerson(ADAEZE, { sharesAmounts: shareAmounts });
        else if (mine.grill)
          mine = { ...mine, grill: { ...mine.grill, shareAmounts } };
        return { data: { shareAmounts } };
      },
    ],
    [
      'PATCH',
      under(`/${ANY}`),
      ({ match, body }) => {
        const shownName = String(body.shownName);
        const showPhoto = body.showPhoto === true;
        if (match[1] === ADAEZE)
          changePerson(ADAEZE, { name: shownName, photo: showPhoto });
        else if (mine.grill)
          mine = { ...mine, grill: { ...mine.grill, shownName, showPhoto } };
        const place = places().find((one) => one.memberId === match[1]);
        return place ? { data: place } : NOT_FOUND;
      },
    ],
    ['POST', under(`/${ANY}/report-business`), () => NOTHING],
    [
      'POST',
      under(`/${ANY}/leave`),
      ({ match }) => {
        if (match[1] === ADAEZE)
          change({ people: mama.people.filter((one) => one.id !== ADAEZE) });
        else mine = { ...mine, grill: null };
        return NOTHING;
      },
    ],
  ],
  reset: () => {
    mine = fresh();
  },
};
