import {
  resolveCover,
  type ConnectedAppView,
  type MyProfile,
  type NotificationPrefsView,
  type PhoneAlertChoices,
  type RecoveryEmailStatus,
  type SessionView,
  type TipAmounts,
} from '@tipme/contracts';
import type { MadeUpAnswer, MadeUpPart } from '../answer';
import recorded from '../data/me.json';
import { onRecord } from './tips';

const PROFILE = recorded['/v1/me/profile'].data as unknown as MyProfile;
/** Names somebody else has: the rest are free. */
const TAKEN = ['tobi', 'ngozi', 'chefngozi', 'emeka', 'mamaput'];
const DEVICES: SessionView[] = [
  {
    id: 'demo-device-1',
    deviceLabel: 'TipMe app on this phone',
    createdAt: '2026-12-04T09:00:00.000Z',
    lastSeenAt: '2026-12-28T08:00:00.000Z',
    current: true,
  },
  {
    id: 'demo-device-2',
    deviceLabel: 'Chrome on Windows',
    createdAt: '2026-11-12T17:20:00.000Z',
    lastSeenAt: '2026-12-26T19:45:00.000Z',
    current: false,
  },
  {
    id: 'demo-device-3',
    deviceLabel: 'Safari on iPhone',
    createdAt: '2026-10-30T07:10:00.000Z',
    lastSeenAt: '2026-12-02T06:30:00.000Z',
    current: false,
  },
];
const APPS: ConnectedAppView[] = [
  {
    grant: 'demo-grant-1',
    appName: 'Stream Alerts',
    website: 'https://streamalerts.example',
    mode: 'live',
    reviewed: true,
    suspended: false,
    scopes: ['tips:read'],
    allowedAt: '2026-12-08T13:05:00.000Z',
    lastUsedAt: '2026-12-27T20:10:00.000Z',
  },
];

const fresh = () => ({
  profile: PROFILE,
  prefs: recorded['/v1/me/notification-preferences']
    .data as NotificationPrefsView,
  recovery: recorded['/v1/me/recovery-email'].data as RecoveryEmailStatus,
  devices: DEVICES,
  apps: APPS,
  phone: null as PhoneAlertChoices | null,
});
let now = fresh();

const refuse = (status: number, code: string): MadeUpAnswer => ({
  status,
  error: { code },
});
const DONE: MadeUpAnswer = { data: null };
const change = (next: Partial<MyProfile>): MadeUpAnswer => {
  now.profile = { ...now.profile, ...next };
  return { data: now.profile };
};
/** "adaeze@example.com" as the server shows a second address: "a••••@example.com". */
const masked = (email: string) => email.replace(/^(.).*@/, '$1••••@');

function chooseCover(body: Record<string, unknown>): MadeUpAnswer {
  const { design, colour, animation, motion } = body as {
    design?: string | null;
    colour?: string | null;
    animation?: string | null;
    motion?: 'once' | 'loop' | null;
  };
  const cover = resolveCover({
    handle: now.profile.handle,
    plan: now.profile.plan,
    coverPath: null,
    coverDesign: design ?? null,
    coverColour: colour ?? null,
    coverAnimation: animation ?? null,
    coverMotion: motion ?? null,
  });
  return change({
    cover,
    coverChoice: {
      design: design ?? null,
      colour: colour ?? null,
      animation: animation ?? null,
      motion: motion ?? null,
      hasPhoto: false,
    },
  });
}

function rename(handle: string): MadeUpAnswer {
  if (TAKEN.includes(handle)) return refuse(409, 'HANDLE_TAKEN');
  const { profile } = now;
  const { used, allowed } = profile.handleChanges ?? { used: 0, allowed: 3 };
  return change({
    handle,
    previousHandles: [...(profile.previousHandles ?? []), profile.handle],
    handleChanges: { used: used + 1, allowed },
  });
}

/** Settings: what is saved here is remembered until the next test. Every code is right. */
export const settings: MadeUpPart = {
  routes: [
    ['GET', /^\/v1\/me\/profile$/, () => ({ data: now.profile })],
    ['PATCH', /^\/v1\/me\/profile$/, ({ body }) => change(body)],
    [
      'PUT',
      /^\/v1\/me\/page\/state$/,
      ({ body }) => change({ pageState: body.state as MyProfile['pageState'] }),
    ],
    [
      'PUT',
      /^\/v1\/me\/tip-amounts$/,
      ({ body }) => change({ tipAmounts: body as unknown as TipAmounts }),
    ],
    [
      'PUT',
      /^\/v1\/me\/links$/,
      ({ body }) =>
        change({
          links: body.links as MyProfile['links'],
          socialsPublic: body.show !== false,
        }),
    ],
    [
      'PUT',
      /^\/v1\/me\/thanks$/,
      ({ body }) =>
        change({
          thanks: {
            line: null,
            style: 'paper',
            signed: false,
            ...now.profile.thanks,
            ...body,
          },
        }),
    ],
    ['PUT', /^\/v1\/me\/cover-design$/, ({ body }) => chooseCover(body)],
    [
      'GET',
      /^\/v1\/handles\/([^/]+)\/availability$/,
      ({ match }) => {
        const handle = decodeURIComponent(match[1]!).toLowerCase();
        return {
          data: {
            handle,
            status: !/^\w{3,30}$/.test(handle)
              ? 'invalid'
              : TAKEN.includes(handle)
                ? 'taken'
                : 'available',
          },
        };
      },
    ],
    ['PUT', /^\/v1\/me\/handle$/, ({ body }) => rename(String(body.handle))],

    [
      'GET',
      /^\/v1\/me\/notification-preferences$/,
      () => ({ data: now.prefs }),
    ],
    [
      'PUT',
      /^\/v1\/me\/notification-preferences$/,
      ({ body }) => {
        now.prefs = { ...now.prefs, ...body };
        return { data: now.prefs };
      },
    ],

    [
      'GET',
      /^\/v1\/me\/phone-alerts$/,
      () => ({ data: { available: true, phone: now.phone } }),
    ],
    [
      'PUT',
      /^\/v1\/me\/phone-alerts$/,
      ({ body: { platform: _platform, token: _token, ...choices } }) => {
        now.phone = {
          tips: true,
          withdrawals: true,
          account: true,
          details: false,
          ...now.phone,
          ...choices,
        };
        return { data: { available: true, phone: now.phone } };
      },
    ],
    [
      'DELETE',
      /^\/v1\/me\/phone-alerts$/,
      () => {
        now.phone = null;
        return DONE;
      },
    ],

    ['GET', /^\/v1\/me\/recovery-email$/, () => ({ data: now.recovery })],
    [
      'POST',
      /^\/v1\/me\/recovery-email$/,
      ({ body }) => {
        now.recovery = {
          confirmed: true,
          hint: masked(String(body.email)),
          changesFrom: null,
        };
        return { data: now.recovery };
      },
    ],
    ['POST', /^\/v1\/me\/recovery-email\/(code|change-code)$/, () => DONE],
    [
      'POST',
      /^\/v1\/me\/recovery-email\/remove$/,
      () => {
        now.recovery = { confirmed: false, hint: null, changesFrom: null };
        return DONE;
      },
    ],
    [
      'POST',
      /^\/v1\/me\/email\/code$/,
      () => ({ data: { sent: true, signInCode: true } }),
    ],
    ['POST', /^\/v1\/me\/account\/close-code$/, () => DONE],
    [
      'POST',
      /^\/v1\/me\/email\/confirm$/,
      ({ body }) => {
        const email = String(body.email);
        change({ email, emailVerified: true });
        now.devices = now.devices.filter((one) => one.current);
        return { data: { email } };
      },
    ],

    [
      'GET',
      /^\/v1\/me\/sessions$/,
      () => ({
        data: now.devices.map((one) =>
          one.current ? { ...one, lastSeenAt: onRecord(Date.now()) } : one,
        ),
      }),
    ],
    [
      'DELETE',
      /^\/v1\/me\/sessions\/([\w-]+)$/,
      ({ match }) => {
        now.devices = now.devices.filter((one) => one.id !== match[1]);
        return DONE;
      },
    ],
    [
      'POST',
      /^\/v1\/me\/sessions\/sign-out-others$/,
      () => {
        now.devices = now.devices.filter((one) => one.current);
        return DONE;
      },
    ],
    ['GET', /^\/v1\/me\/connected-apps$/, () => ({ data: now.apps })],
    [
      'POST',
      /^\/v1\/me\/connected-apps\/([\w-]+)\/(revoke|remove)$/,
      ({ match }) => {
        now.apps = now.apps.filter((one) => one.grant !== match[1]);
        return DONE;
      },
    ],
  ],
  reset: () => {
    now = fresh();
  },
};
