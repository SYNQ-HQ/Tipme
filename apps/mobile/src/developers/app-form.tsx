import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { OAuthAppView } from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import {
  feeExample,
  feeSettingOfForm,
  type FeeForm,
} from '@/lib/developers/app-fee-words';
import type { AppForm, AppFormField } from '@/lib/developers/app-words';
import { appLogoSrc } from '@/lib/oauth/scope-words';
import { SCOPES } from '@/lib/redesign-developers';
import { Words } from '~/settings/parts';
import { Logo } from '~/ui/avatar';
import { Field, type InputHandle } from '~/ui/field';
import { Choices, Panel, Problem } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { ADDRESS, Checks, Legend, More, Soft } from './parts';
import { EmailCodeStep, Flow, OnceStep } from './sheets';
import { useAppForm, type SavedApp } from './use-app';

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
  const inputs = useRef<Partial<Record<AppFormField, InputHandle | null>>>({});
  const [saved, setSaved] = useState<SavedApp | null>(null);
  const of = useAppForm({
    app,
    onSaved: (now) => {
      if (now.secrets.length) setSaved(now);
      else onSaved(now.app, now.words);
    },
    // Put in hand once it is drawn.
    onWrong: (found) => {
      const first = (Object.keys(inputs.current) as AppFormField[]).find(
        (name) => found[name],
      );
      requestAnimationFrame(() => {
        if (first) inputs.current[first]?.focus();
      });
    },
  });
  const { form, set, errors, busy, coding } = of;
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
  const once = saved?.secrets[0];
  return (
    <>
      <Panel>
        <View style={styles.logo}>
          <Logo
            size={72}
            name={form.name || '?'}
            src={form.logoFile ? of.picture : appLogoSrc(form.logoUploadId)}
          />
          <View style={styles.logoActs}>
            <Button
              small
              kind="quiet"
              label={of.hasLogo ? 'Change logo' : 'Add a logo'}
              onPress={() => void of.pickLogo()}
            />
            {of.hasLogo && (
              <Button
                small
                kind="quiet"
                label="Remove"
                onPress={of.removeLogo}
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
          onChange={of.setScope}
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
        <Problem>{of.problem}</Problem>
        {of.needsCode && (
          <Soft kind="small">We’ll email you a code first.</Soft>
        )}
        <Button
          full
          kind="purple"
          label={app ? 'Save' : 'Make it'}
          busy={busy && !coding}
          disabled={!online}
          onPress={() => void of.submit()}
          style={styles.save}
        />
      </Panel>
      <Flow
        onClose={of.uncode}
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
              code={of.code}
              yes={app ? 'Save' : 'Make it'}
              busy={busy}
              onSubmit={of.save}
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
