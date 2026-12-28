import { File as FileOnPhone } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  PUBLIC_API_SCOPES,
  type OAuthAppSaved,
  type OAuthAppView,
} from '@tipme/contracts';
import { LOGO_REFUSED } from '@/components/dashboard-poster/developers/apps/app-form';
import { useEmailCode } from '@/components/dashboard-redesign/dev-parts';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import {
  feeExample,
  feeRaisedLine,
  feeSettingOfForm,
  type FeeForm,
} from '@/lib/developers/app-fee-words';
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
import { appLogoSrc } from '@/lib/oauth/scope-words';
import { SCOPES } from '@/lib/redesign-developers';
import { useRun } from '~/business/sheets';
import { Words } from '~/settings/parts';
import { Logo } from '~/ui/avatar';
import { Field, type InputHandle } from '~/ui/field';
import { Choices, Panel, Problem } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { ADDRESS, Checks, Legend, More, Soft } from './parts';
import { EmailCodeStep, Flow, OnceStep, type Once } from './sheets';

const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LOGO_MAX_BYTES = 5 * 1024 * 1024;
type Errors = Partial<Record<AppFormField, string>>;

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
export const clientSecretOnce = (value: string): Once => ({
  title: 'Copy your client secret',
  what: 'secret',
  value,
  after: 'Keep it on your server, never in a web page or an app.',
});

/** The chosen picture, in a kind the server takes (a phone's own kind is made a JPEG); null: none chosen. */
async function chooseLogo(): Promise<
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

/**
 * Make an app, or change one: one form, saved with one button. A server app's secret, and a new live
 * webhook address, work with real accounts, so each waits for the code we email.
 */
export function AppSettings({
  app,
  onSaved,
}: {
  /** The app being changed; none when making one. */
  app?: OAuthAppView;
  /** Saved, and every new secret copied. */
  onSaved: (app: OAuthAppView, words: string) => void;
}) {
  const online = useOnline();
  const [form, setForm] = useState<AppForm>(() =>
    app ? formOf(app) : blankAppForm(),
  );
  const [errors, setErrors] = useState<Errors>({});
  const { busy, problem, go } = useRun();
  const [coding, setCoding] = useState(false);
  const [saved, setSaved] = useState<{
    app: OAuthAppView;
    words: string;
    secrets: Once[];
  } | null>(null);
  /** The picture chosen but not saved yet. */
  const [picture, setPicture] = useState<string | null>(null);
  const inputs = useRef<Partial<Record<AppFormField, InputHandle | null>>>({});
  const code = useEmailCode();
  const set = <K extends keyof AppForm>(name: K, value: AppForm[K]) =>
    setForm((was) => ({ ...was, [name]: value }));
  /** Marks what is wrong, and puts the first of it in hand once it is drawn. */
  const mark = (found: Errors) => {
    setErrors(found);
    const first = (Object.keys(inputs.current) as AppFormField[]).find(
      (name) => found[name],
    );
    requestAnimationFrame(() => {
      if (first) inputs.current[first]?.focus();
    });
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
    let result;
    if (app) {
      // The kind is chosen once, when the app is made.
      const { kind: _kind, ...body } = bodyOf(ready, app.description);
      void _kind;
      result = await developerAppsApi.update(app.clientId, {
        ...body,
        ...emailCode,
      });
    } else
      result = await developerAppsApi.make({ ...bodyOf(ready), ...emailCode });
    if (!result.ok) {
      if (coding && code.refused(result)) return;
      setCoding(false);
      const found = formErrorsOf(result);
      if (Object.keys(found).length) return mark(found);
      return refusal(result);
    }
    setErrors({});
    setCoding(false);
    const now = result.data.app;
    const raised = app && now.fee ? feeRaisedLine(app.fee, now.fee) : null;
    const secrets = secretsOf(result.data);
    const words =
      raised ??
      (now.pendingRevision
        ? 'Saved. People see the old version until TipMe reviews it.'
        : 'Saved');
    if (secrets.length) setSaved({ app: now, words, secrets });
    else onSaved(now, words);
  };
  const submit = async () => {
    if (!needsCode) return save();
    const failed = await code.ask();
    if (failed) return failed;
    setCoding(true);
  };
  const text = (
    name:
      | 'name'
      | 'website'
      | 'privacyUrl'
      | 'redirectUris'
      | 'returnUrls'
      | 'webhookUrlTest'
      | 'webhookUrlLive',
  ) => ({
    value: form[name],
    problem: errors[name],
    onChangeText: (value: string) => set(name, value),
  });
  const hold = (name: AppFormField, input: InputHandle | null) => {
    inputs.current[name] = input;
  };
  const address = { ...ADDRESS, placeholder: 'https://' };
  const has = form.logoUploadId !== null || Boolean(form.logoFile);
  const pick = async () => {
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
  };
  const once = saved?.secrets[0];
  return (
    <>
      <Panel>
        <View style={styles.logo}>
          <Logo
            size={72}
            name={form.name || '?'}
            src={form.logoFile ? picture : appLogoSrc(form.logoUploadId)}
          />
          <View style={styles.logoActs}>
            <Button
              small
              kind="quiet"
              label={has ? 'Change logo' : 'Add a logo'}
              onPress={() => void pick()}
            />
            {has && (
              <Button
                small
                kind="quiet"
                label="Remove"
                onPress={() =>
                  setForm({ ...form, logoUploadId: null, logoFile: null })
                }
              />
            )}
          </View>
        </View>
        <Problem>{errors.logoUploadId}</Problem>
        <Field
          label="Name"
          maxLength={40}
          autoComplete="off"
          hint="People see it when they connect."
          {...text('name')}
          ref={(input) => hold('name', input)}
        />
        {!app && (
          <>
            <Legend>What kind?</Legend>
            <Choices
              label="What kind?"
              options={[
                {
                  id: 'server',
                  label: 'It runs on a server',
                  small: 'It can keep a secret',
                },
                {
                  id: 'public',
                  label: 'A phone or browser app',
                  small: 'It can’t keep a secret',
                },
              ]}
              value={form.kind}
              onChange={(kind) => set('kind', kind)}
            />
          </>
        )}
        <Field
          label="Website"
          {...address}
          {...text('website')}
          ref={(input) => hold('website', input)}
        />
        <Field
          label="Privacy policy"
          {...address}
          {...text('privacyUrl')}
          ref={(input) => hold('privacyUrl', input)}
        />
        <Field
          multiline
          {...ADDRESS}
          label="Where people go after connecting"
          hint="One address on each line, up to 10. http://localhost works in Test."
          {...text('redirectUris')}
          ref={(input) => hold('redirectUris', input)}
        />
        <Checks
          legend="It can ask for"
          options={SCOPES}
          chosen={form.scopes}
          problem={errors.scopes}
          onChange={(id, on) =>
            set(
              'scopes',
              PUBLIC_API_SCOPES.filter((scope) =>
                scope === id ? on : form.scopes.includes(scope),
              ),
            )
          }
        />
        <Fee
          form={form}
          problem={errors.fee}
          onChange={(fee) => set('fee', fee)}
        />
        <More
          on="sheet"
          name="Payments and webhooks"
          open={Boolean(
            errors.returnUrls ?? errors.webhookUrlTest ?? errors.webhookUrlLive,
          )}
        >
          <Field
            multiline
            {...ADDRESS}
            label="Where people go after paying, if you like"
            hint="One address on each line, up to 10."
            {...text('returnUrls')}
            ref={(input) => hold('returnUrls', input)}
          />
          <Field
            label="Test webhook, if you like"
            {...address}
            {...text('webhookUrlTest')}
            ref={(input) => hold('webhookUrlTest', input)}
          />
          <Field
            label="Live webhook, if you like"
            hint="It’s told what happens for everyone connected."
            {...address}
            {...text('webhookUrlLive')}
            ref={(input) => hold('webhookUrlLive', input)}
          />
        </More>
        <Problem>{problem}</Problem>
        {needsCode && <Soft kind="small">We’ll email you a code first.</Soft>}
        <Button
          full
          kind="purple"
          label={app ? 'Save' : 'Make it'}
          busy={busy && !coding}
          disabled={!online}
          onPress={() => void go(submit)}
          style={styles.save}
        />
      </Panel>
      <Flow
        onClose={() => setCoding(false)}
        step={
          once ? (
            <OnceStep
              key={once.value}
              once={once}
              onDone={() => {
                const secrets = saved.secrets.slice(1);
                if (secrets.length) return setSaved({ ...saved, secrets });
                setSaved(null);
                onSaved(saved.app, saved.words);
              }}
            />
          ) : coding ? (
            <EmailCodeStep
              code={code}
              yes={app ? 'Save' : 'Make it'}
              busy={busy}
              onSubmit={() => void go(save)}
            />
          ) : null
        }
      />
    </>
  );
}

/** The app's own fee on top of each tip. TipMe sets the most it can be, and says so, not how much. */
function Fee({
  form,
  problem,
  onChange,
}: {
  form: AppForm;
  problem?: string;
  onChange: (fee: FeeForm) => void;
}) {
  const t = useTheme();
  const { fee, feesOpen, ownerOnCollect } = form;
  const off = !feesOpen || !ownerOnCollect;
  const setting = feeSettingOfForm(fee);
  const example = off || !setting ? null : feeExample(setting);
  const small = feesOpen ? undefined : 'Not open yet';
  return (
    <>
      <Legend>Your fee on each tip</Legend>
      <Choices
        label="Your fee on each tip"
        options={[
          { id: 'none', label: 'None', disabled: off },
          { id: 'percent', label: 'A percentage', small, disabled: off },
          { id: 'fixed', label: 'A fixed amount', small, disabled: off },
        ]}
        value={fee.kind}
        onChange={(kind) => onChange({ ...fee, kind })}
      />
      {feesOpen && !ownerOnCollect && (
        <>
          <Soft kind="small">
            TipMe has to collect your own tips before you can add a fee.
          </Soft>
          <TextButton
            label="Ask us to move you"
            href="/dashboard/help"
            color={t.sheetLink}
          />
        </>
      )}
      {!off && fee.kind === 'percent' && (
        <Field
          label="Percentage"
          keyboardType="decimal-pad"
          autoComplete="off"
          placeholder="2.5"
          hint="TipMe sets the most it can be."
          problem={problem}
          value={fee.percent}
          onChangeText={(percent) => onChange({ ...fee, percent })}
        />
      )}
      {!off && fee.kind === 'fixed' && (
        <Field
          label="Amount in naira"
          keyboardType="number-pad"
          autoComplete="off"
          hint="On a small tip it’s cut to the most TipMe allows."
          problem={problem}
          value={fee.naira}
          onChangeText={(naira) => onChange({ ...fee, naira })}
        />
      )}
      {example && (
        <Soft kind="small">
          <Words
            of={`On a ₦5,000 tip, the supporter pays ${formatNaira(example.paysMinor)}. ${formatNaira(example.feeMinor)} of it is yours, less the cost of the payment.`}
          />
        </Soft>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  logo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 16,
  },
  logoActs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    flexShrink: 1,
    gap: 8,
  },
  save: { marginTop: 16 },
});
