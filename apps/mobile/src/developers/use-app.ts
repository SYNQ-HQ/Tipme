import { File as FileOnPhone } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import {
  PUBLIC_API_SCOPES,
  type OAuthAppSaved,
  type OAuthAppView,
  type PublicApiScope,
} from '@tipme/contracts';
import { LOGO_REFUSED } from '@/components/dashboard-poster/developers/apps/app-form';
import { useEmailCode } from '@/components/dashboard-redesign/dev-parts';
import { feeRaisedLine } from '@/lib/developers/app-fee-words';
import {
  blankAppForm,
  bodyOf,
  formErrorsOf,
  formOf,
  type AppForm,
  type AppFormField,
} from '@/lib/developers/app-words';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { refusal } from '@/lib/developers/developer-words';
import type { PickerOutcome } from '@/lib/photo-errors';
import { useRun } from '~/business/sheets';
import type { Once } from './once';

const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const LOGO_MAX_BYTES = 5 * 1024 * 1024;
export type AppErrors = Partial<Record<AppFormField, string>>;

/** A client id only; anything else is not an app, and never goes into an address. */
export const isClientId = (id: string) => /^app_[0-9A-Za-z]{24}$/.test(id);

export const clientSecretOnce = (value: string): Once => ({
  title: 'Copy your client secret',
  what: 'secret',
  value,
  after: 'Keep it on your server, never in a web page or an app.',
});
/** Every secret an answer made, each shown once, one after the other. */
function secretsOf(saved: OAuthAppSaved): Once[] {
  const { clientSecret, webhookSecrets } = saved;
  const out: Once[] = [];
  if (clientSecret) out.push(clientSecretOnce(clientSecret));
  for (const mode of ['test', 'live'] as const) {
    const value = webhookSecrets[mode];
    if (value)
      out.push({
        title: `Copy your ${mode} signing secret`,
        what: 'secret',
        value,
        after: 'Use it to check a webhook came from TipMe.',
      });
  }
  return out;
}

/** The chosen picture, in a kind the server takes (a phone's own kind is made a JPEG); null: none chosen. */
export async function chooseLogo(): Promise<
  { uri: string; file: File } | 'refused' | null
> {
  try {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      exif: false,
    });
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset) return null;
    let { uri } = asset;
    if (!LOGO_TYPES.includes(asset.mimeType ?? '')) {
      const whole = await ImageManipulator.manipulate(uri).renderAsync();
      uri = (await whole.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 }))
        .uri;
    }
    const file = new FileOnPhone(uri);
    if (file.size > LOGO_MAX_BYTES) return 'refused';
    return { uri, file: file as unknown as File };
  } catch {
    return 'refused';
  }
}

export interface SavedApp {
  app: OAuthAppView;
  /** What to say about it. */
  words: string;
  /** People who already agreed go on paying the old fee: worth more than a line at the bottom. */
  raised: boolean;
  /** Every new secret, each to be copied before the next. */
  secrets: Once[];
}
/** What a save answered, and what to say about it; `was`: the app before it. */
function savedOf(saved: OAuthAppSaved, was?: OAuthAppView): SavedApp {
  const { app } = saved;
  const raised = was && app.fee ? feeRaisedLine(was.fee, app.fee) : null;
  return {
    app,
    raised: Boolean(raised),
    secrets: secretsOf(saved),
    words:
      raised ??
      (app.pendingRevision
        ? 'Saved. People see the old version until TipMe reviews it.'
        : 'Saved'),
  };
}

/** The form an app is changed with, and all it has already. The kind is chosen once, when it is made. */
function changesOf(form: AppForm, app: OAuthAppView) {
  const { kind: _kind, ...body } = bodyOf(form, app.description);
  void _kind;
  return body;
}

/**
 * Making an app, or changing one, without its drawing. A server app's secret, and a new live webhook address,
 * work with real accounts, so each waits for the code we email.
 */
export function useAppForm({
  app,
  onSaved,
  onWrong,
}: {
  /** The app being changed; none when making one. */
  app?: OAuthAppView;
  onSaved: (saved: SavedApp) => void;
  /** What is wrong: the first of it is put in hand. */
  onWrong: (found: AppErrors) => void;
}) {
  const [form, setForm] = useState<AppForm>(() =>
    app ? formOf(app) : blankAppForm(),
  );
  const [errors, setErrors] = useState<AppErrors>({});
  const { busy, problem, go } = useRun();
  const [coding, setCoding] = useState(false);
  /** The picture chosen but not saved yet. */
  const [picture, setPicture] = useState<string | null>(null);
  const code = useEmailCode();
  const kept = useRef(false);
  const set = <K extends keyof AppForm>(name: K, value: AppForm[K]) =>
    setForm((was) => ({ ...was, [name]: value }));
  const mark = (found: AppErrors) => {
    setErrors(found);
    onWrong(found);
  };
  const liveHook = form.webhookUrlLive.trim();
  const needsCode =
    (!app && form.kind === 'server') ||
    (liveHook !== '' && liveHook !== (app?.webhooks.live?.url ?? ''));

  const save = async () => {
    // The logo goes up only now, so a form left half done leaves nothing behind.
    let ready = form;
    if (form.logoFile) {
      const logo = await developerAppsApi.uploadLogo(form.logoFile);
      if (!logo.ok) {
        setCoding(false);
        return mark({
          logoUploadId: ['INVALID_IMAGE', 'IMAGE_TOO_LARGE'].includes(logo.code)
            ? LOGO_REFUSED
            : refusal(logo),
        });
      }
      ready = { ...form, logoUploadId: logo.data.id, logoFile: null };
      setForm(ready);
    }
    const emailCode = needsCode ? { emailCode: code.code } : {};
    const result = app
      ? await developerAppsApi.update(app.clientId, {
          ...changesOf(ready, app),
          ...emailCode,
        })
      : await developerAppsApi.make({ ...bodyOf(ready), ...emailCode });
    if (!result.ok) {
      if (coding && code.refused(result)) return;
      setCoding(false);
      const found = formErrorsOf(result);
      if (Object.keys(found).length) return mark(found);
      return refusal(result);
    }
    setErrors({});
    setCoding(false);
    kept.current = true;
    onSaved(savedOf(result.data, app));
  };
  const submit = async () => {
    if (!needsCode) return save();
    const failed = await code.ask();
    if (failed) return failed;
    setCoding(true);
  };
  return {
    form,
    set,
    errors,
    busy,
    problem,
    code,
    coding,
    uncode: () => setCoding(false),
    needsCode,
    /** To the code, or saved. True when it was saved. */
    submit: async () => {
      kept.current = false;
      await go(submit);
      return kept.current;
    },
    /** With the code typed. */
    save: () => void go(save),
    setScope: (id: PublicApiScope, on: boolean) =>
      set(
        'scopes',
        PUBLIC_API_SCOPES.filter((scope) =>
          scope === id ? on : form.scopes.includes(scope),
        ),
      ),
    picture,
    hasLogo: form.logoUploadId !== null || Boolean(form.logoFile),
    pickLogo: async () => {
      const chosen = await chooseLogo();
      if (!chosen) return;
      const refused = chosen === 'refused';
      setErrors((was) => ({
        ...was,
        logoUploadId: refused ? LOGO_REFUSED : undefined,
      }));
      if (refused) return;
      setPicture(chosen.uri);
      set('logoFile', chosen.file);
    },
    removeLogo: () => setForm({ ...form, logoUploadId: null, logoFile: null }),
  };
}

/** The app's logo, changed on its own page: nothing goes up before Save. */
export function useAppLogo({
  app,
  onSaved,
}: {
  app: OAuthAppView;
  onSaved: (saved: SavedApp) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keep = async (logoUploadId: string | null) => {
    const result = await developerAppsApi.update(app.clientId, {
      ...changesOf(formOf(app), app),
      logoUploadId,
    });
    if (result.ok) onSaved(savedOf(result.data, app));
    return result;
  };
  return {
    busy,
    error,
    save: async (picture: Blob): Promise<PickerOutcome> => {
      setBusy(true);
      setError('');
      const logo = await developerAppsApi.uploadLogo(picture);
      const result = logo.ok ? await keep(logo.data.id) : logo;
      setBusy(false);
      if (result.ok) return { ok: true };
      return !logo.ok &&
        ['INVALID_IMAGE', 'IMAGE_TOO_LARGE'].includes(logo.code)
        ? { ok: false, message: LOGO_REFUSED }
        : { ok: false, message: refusal(result), retry: true };
    },
    remove: async () => {
      setBusy(true);
      setError('');
      const result = await keep(null);
      setBusy(false);
      if (!result.ok) setError(refusal(result));
    },
  };
}

/** A new client secret, without its drawing: always with the emailed code. */
export function useRollSecret({
  app,
  onMade,
}: {
  app: OAuthAppView;
  onMade: (app: OAuthAppView, secret: string | null) => void;
}) {
  const [old, setOld] = useState<'keep' | 'stop'>('keep');
  const [coding, setCoding] = useState(false);
  const { busy, problem, go } = useRun();
  const code = useEmailCode();
  const roll = async () => {
    const result = await developerAppsApi.rollSecret(app.clientId, {
      keepOld: old === 'keep',
      emailCode: code.code,
    });
    if (result.ok) return onMade(result.data.app, result.data.clientSecret);
    if (code.refused(result)) return;
    setCoding(false);
    return refusal(result);
  };
  return {
    old,
    setOld,
    busy,
    problem,
    code,
    coding,
    uncode: () => setCoding(false),
    next: () =>
      void go(async () => {
        const failed = await code.ask();
        if (failed) return failed;
        setCoding(true);
      }),
    roll: () => void go(roll),
  };
}
export const STOP_SECRET: {
  id: 'keep' | 'stop';
  label: string;
  small: string;
}[] = [
  {
    id: 'keep',
    label: 'In 24 hours',
    small: 'Time to change it on your server',
  },
  {
    id: 'stop',
    label: 'Now',
    small: 'Your app can’t connect anyone until you change it',
  },
];

/** What staff look for before anyone can connect it. */
export const NEEDED = [
  ['A privacy policy that opens', 'It says what you do with people’s details.'],
  ['Only what you need', 'If you ask for messages, say why.'],
  ['Your own name and logo', 'Not TipMe’s, or another brand’s.'],
  ['Addresses on your own website', 'http://localhost is only for Test.'],
] as const;

/** Sending it to staff, with what it does. */
export function useReview({
  app,
  onChange,
}: {
  app: OAuthAppView;
  onChange: (app: OAuthAppView) => void;
}) {
  const [note, setNote] = useState(app.reviewNote ?? '');
  const { busy, problem, setProblem, go } = useRun();
  return {
    note,
    type: (text: string) => {
      setNote(text);
      setProblem('');
    },
    busy,
    problem,
    send: () =>
      void go(async () => {
        if (note.trim() === '') return 'Tell us what it does.';
        const result = await developerAppsApi.sendForReview(app.clientId, {
          note: note.trim(),
        });
        if (!result.ok) return refusal(result);
        onChange(result.data);
      }),
  };
}

export const APP_ADDRESSES = [
  ['Ask to connect', 'https://usetipme.xyz/oauth/authorize'],
  ['Get a token', 'https://open.usetipme.xyz/oauth/token'],
  ['Stop a token', 'https://open.usetipme.xyz/oauth/revoke'],
] as const;
