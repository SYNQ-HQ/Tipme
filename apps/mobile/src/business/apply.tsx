import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useApplyForm } from '@/app/dashboard/business/apply/use-apply-form';
import { useOnline } from '@/components/use-online';
import { businessHref } from '@/lib/business/pro-api';
import type { SetupField } from '@/lib/business/setup-form';
import { PRESSED } from '~/account/form';
import { Heart } from '~/ui/heart';
import { Field, type InputHandle } from '~/ui/field';
import { Card, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Quiet, useReadOut } from '~/withdraw/parts';
import { AddressField } from './address-field';
import { Acts, Lead } from './parts';

/** In the order they stand on the page. */
const FIELDS: readonly SetupField[] = [
  'name',
  'slug',
  'location.name',
  'location.slug',
  'location.address',
  'contactName',
  'contactEmail',
  'contactPhone',
];

/**
 * Create your business (business-apply.tsx on the website). The fields, rules, request and answer are
 * useApplyForm()'s.
 */
export function Apply() {
  const t = useTheme();
  const {
    emailVerified,
    host,
    form,
    set,
    setSlugTyped,
    errors,
    formError,
    busy,
    made,
    submit,
  } = useApplyForm();
  const online = useOnline();
  // The first wrong field takes the keyboard, once for each refusal.
  const [inputs] = useState(() => new Map<SetupField, InputHandle | null>());
  useEffect(() => {
    const wrong = FIELDS.find((name) => errors[name]);
    if (wrong) inputs.get(wrong)?.focus();
  }, [errors, inputs]);

  // Marked and still empty: "missing". A wrong one says so beside itself, and takes the focus.
  const missing =
    (errors.name && !form.name.trim()) ||
    (errors['location.name'] && !form.locationName.trim()) ||
    (errors['location.address'] && !form.address.trim()) ||
    (errors.contactName && !form.contactName.trim()) ||
    (errors.contactEmail && !form.contactEmail.trim());
  const said =
    missing || formError
      ? {
          title: missing ? 'A few things are missing' : 'We couldn’t send it',
          body: missing
            ? 'They’re marked below.'
            : `${formError} Everything you typed is still here.`,
        }
      : null;
  const thanks = made ? `Thanks. We’re checking ${made.name}.` : '';
  useReadOut(thanks || (said ? `${said.title}. ${said.body}` : ''));

  if (made)
    return (
      <Screen title="Create your business">
        <Card testID="business-applied" style={styles.made}>
          <Heart mood="busy" />
          <Txt kind="lead" color={t.cardInk} center>
            {thanks}
          </Txt>
          <Txt color={t.cardQuiet} center>
            Your codes go live once it’s verified.
          </Txt>
          <Acts>
            <Button
              label="Go to your business"
              kind="white"
              small
              href={businessHref(made.id)}
            />
          </Acts>
        </Card>
      </Screen>
    );
  if (!emailVerified)
    return (
      <Screen title="Create your business">
        <Lead
          title="Confirm your email first"
          body="TipMe uses it to reach you about the business."
        >
          <Button
            label="Go to Settings"
            kind="white"
            small
            href="/dashboard/settings"
          />
        </Lead>
      </Screen>
    );

  const field = (key: keyof typeof form, name: SetupField) => ({
    ref: (input: InputHandle | null) => {
      inputs.set(name, input);
    },
    value: form[key],
    problem: errors[name],
    onChangeText: (text: string) => set(key, text),
  });
  const address = (key: 'slug' | 'locationSlug', name: SetupField) => ({
    ...field(key, name),
    onChangeText: (text: string) => {
      setSlugTyped((typed) => ({
        ...typed,
        [key === 'slug' ? 'business' : 'location']: true,
      }));
      set(key, text.toLowerCase());
    },
  });
  return (
    <Screen title="Create your business" testID="business-apply">
      {said && <Lead title={said.title} body={said.body} />}
      <Panel title="Your business">
        <Field
          label="Business name"
          maxLength={80}
          autoComplete="organization"
          autoCapitalize="words"
          {...field('name', 'name')}
        />
        <AddressField
          label="Address on TipMe"
          lead={`${host}/b/`}
          maxLength={40}
          hint="It can’t change after TipMe verifies you."
          {...address('slug', 'slug')}
        />
      </Panel>
      <Panel title="First place">
        <Field
          label="Name of the place"
          maxLength={60}
          autoComplete="off"
          autoCapitalize="words"
          placeholder="Yaba"
          {...field('locationName', 'location.name')}
        />
        <AddressField
          label="Its address on TipMe"
          lead={`…/${form.slug || 'name'}/`}
          maxLength={30}
          {...address('locationSlug', 'location.slug')}
        />
        <Field
          label="Street address"
          maxLength={200}
          autoComplete="street-address"
          {...field('address', 'location.address')}
        />
      </Panel>
      <Panel title="Who should TipMe contact?">
        <Quiet>Customers don’t see this.</Quiet>
        <Field
          label="Name"
          maxLength={80}
          autoComplete="name"
          autoCapitalize="words"
          {...field('contactName', 'contactName')}
        />
        <Field
          label="Email"
          maxLength={254}
          autoComplete="email"
          keyboardType="email-address"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect={false}
          {...field('contactEmail', 'contactEmail')}
        />
        <Field
          label="Phone, if you like"
          maxLength={32}
          autoComplete="tel"
          keyboardType="phone-pad"
          inputMode="tel"
          {...field('contactPhone', 'contactPhone')}
        />
        <Button
          full
          kind="purple"
          label={
            !online
              ? 'Send when you’re back online'
              : busy
                ? 'Sending…'
                : 'Send to TipMe'
          }
          busy={busy}
          disabled={!online}
          onPress={() => void submit(PRESSED as Parameters<typeof submit>[0])}
          style={{ marginTop: 18 }}
        />
      </Panel>
    </Screen>
  );
}

const styles = StyleSheet.create({
  made: { alignItems: 'center', gap: 6 },
});
