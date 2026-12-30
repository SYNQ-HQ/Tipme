import { useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { GIVING_ORG_TYPES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  useGivingRegister,
  type RegisterFields,
} from '@/app/dashboard/giving/register/use-giving-register';
import { useOnline } from '@/components/use-online';
import { registerWords, whyNot } from '@/lib/redesign-giving-start';
import { Field } from '~/ui/field';
import { Card, Panel, Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Select } from './choose';
import { useVisits } from './page';
import { Acts, PRESSED, Soft } from './parts';

const { types: TYPES, checkFields: CHECK_FIELDS } = GIVING_COPY.setup;

/** Adding an organisation. It is set up straight away, and takes gifts once TipMe has verified it. */
export function GivingRegister() {
  const t = useTheme();
  const router = useRouter();
  const {
    emailVerified,
    host,
    form,
    set,
    typeSlug,
    errors,
    formError,
    busy,
    submit,
  } = useGivingRegister();
  const online = useOnline();
  // Once added, the new organisation opens over this form: coming back passes it by.
  useVisits(() => {
    if (busy && router.canGoBack()) router.back();
  });
  if (!emailVerified)
    return (
      <Screen title="Add your organisation" testID="giving-register">
        <Card>
          <Txt kind="lead" color={t.cardInk}>
            Confirm your email first
          </Txt>
          <Txt kind="small" color={t.cardQuiet}>
            TipMe writes to you there about your organisation.
          </Txt>
          <Acts>
            <Button
              label="Go to Settings"
              kind="white"
              small
              href="/dashboard/settings"
            />
          </Acts>
        </Card>
      </Screen>
    );
  const marked = Object.keys(errors).length > 0;
  const field = (key: Exclude<keyof RegisterFields, 'type'>) => ({
    value: form[key],
    editable: !busy,
    problem: registerWords(key, errors[key]),
    onChangeText: (next: string) => set(key, next),
  });
  return (
    <Screen title="Add your organisation" testID="giving-register">
      <Panel title="Your organisation">
        <Field
          label="Name"
          maxLength={80}
          autoComplete="organization"
          {...field('name')}
        />
        <Field
          label="Address on TipMe"
          lead={`${host}/give/`}
          maxLength={40}
          autoCapitalize="none"
          autoCorrect={false}
          hint="It can’t change after TipMe verifies you."
          {...field('slug')}
          onChangeText={typeSlug}
        />
        <Select
          label="Kind of organisation"
          options={GIVING_ORG_TYPES.map((type) => ({
            id: type,
            label: TYPES[type],
          }))}
          value={form.type}
          onChange={(type) => set('type', type)}
        />
        <Field
          label="About, if you like"
          multiline
          maxLength={500}
          hint="A line or two people read on your page."
          {...field('description')}
        />
      </Panel>
      <Panel title="Who should TipMe contact?">
        <Soft>People who give don’t see this.</Soft>
        <Field
          label="Name"
          maxLength={80}
          autoComplete="name"
          {...field('contactName')}
        />
        <Field
          label="Email"
          maxLength={254}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          {...field('contactEmail')}
        />
        <Field
          label="Phone, if you like"
          maxLength={32}
          keyboardType="phone-pad"
          autoComplete="tel"
          {...field('contactPhone')}
        />
        <Problem>
          {marked
            ? CHECK_FIELDS
            : formError
              ? `We couldn’t send it. ${whyNot(formError)} Everything you typed is still here.`
              : null}
        </Problem>
        <Button
          label={
            !online
              ? 'Add it when you’re back online'
              : busy
                ? 'Adding…'
                : 'Add it'
          }
          kind="purple"
          full
          busy={busy}
          disabled={!online}
          onPress={() => void submit(PRESSED)}
          style={styles.add}
        />
        <Soft>
          You can set everything up straight away. It takes gifts once TipMe has
          verified it.
        </Soft>
      </Panel>
    </Screen>
  );
}

const styles = StyleSheet.create({ add: { marginTop: 18 } });
