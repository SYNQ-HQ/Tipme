import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';
import type { TextInputProps } from 'react-native';
import { GIVING_ORG_TYPES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  useGivingRegister,
  type RegisterFields,
} from '@/app/dashboard/giving/register/use-giving-register';
import { useOnline } from '@/components/use-online';
import { registerWords, whyNot } from '@/lib/redesign-giving-start';
import { PRESSED } from '~/account/form';
import { go } from '~/native/go';
import { ListField, Section } from '~/ui/list';
import { NewLogoField } from '~/ui/new-logo';
import { Alone, Notice } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { LINK } from './purposes';

const { types: TYPES, checkFields: CHECK_FIELDS } = GIVING_COPY.setup;
/** The contract's own. */
const ABOUT = 500;
type Typed = Exclude<keyof RegisterFields, 'type'>;

/** A new organisation, sent for TipMe to check (the board, batch 25). Its own place opens as soon as it is sent. */
export function NewOrganisation() {
  const online = useOnline();
  const register = useGivingRegister();
  const { form, set, errors, formError, busy, host, logo, logoLost } = register;
  const router = useRouter();
  const without = useEffectEvent((id: string, name: string) => {
    say(`We’re checking ${name}. Its logo didn’t save. Add it in Page.`);
    go(router, `/dashboard/giving?org=${encodeURIComponent(id)}`, 'push');
  });
  useEffect(() => {
    if (logoLost) without(logoLost.id, logoLost.name);
  }, [logoLost]);
  const sorry = useEffectEvent(() => buzz.refused());
  const refused = formError !== '' || Object.keys(errors).length > 0;
  useEffect(() => {
    if (refused) sorry();
  }, [refused]);

  if (!register.emailVerified)
    return (
      <Screen title="New organisation" small middle>
        <Alone
          icon="lock"
          title="Confirm your email first"
          body="TipMe uses it to reach you about the organisation."
        >
          <Button
            kind="purple"
            label="Confirm email"
            href="/dashboard/settings/security?open=email"
          />
        </Alone>
      </Screen>
    );
  const field = (
    key: Typed,
    label: string,
    more: {
      says?: string;
      lead?: string;
      hideLabel?: boolean;
      room?: number;
    } & TextInputProps,
  ) => (
    <ListField
      key={key}
      label={label}
      value={form[key]}
      editable={!busy}
      onChangeText={(text) => set(key, text)}
      {...more}
    />
  );
  /** Under a list: what is wrong in it, else what to know. */
  const under = (fields: readonly Typed[], otherwise?: string) => {
    const wrong = fields
      .map((key) => registerWords(key, errors[key]))
      .filter(Boolean)
      .join(' ');
    return { foot: wrong || otherwise, bad: wrong !== '' };
  };
  return (
    <Screen
      title="New organisation"
      small
      held={busy}
      testID="giving-register"
      act={{
        label: 'Send',
        main: true,
        disabled: busy || !online || form.name.trim() === '',
        onPress: () =>
          void register.submit(
            PRESSED as Parameters<typeof register.submit>[0],
          ),
      }}
    >
      {formError !== '' && formError !== CHECK_FIELDS && (
        <Notice
          title="That didn’t send"
          body={`${whyNot(formError)} Everything you typed is still here.`}
        />
      )}
      <NewLogoField name={form.name} icon="tips" logo={logo} disabled={busy} />
      <Section
        {...under(
          ['name', 'slug'],
          'The link can’t change once TipMe has checked it.',
        )}
      >
        {field('name', 'Name', {
          says: 'Organisation name',
          maxLength: 80,
          autoCapitalize: 'words',
          textContentType: 'organizationName',
          placeholder: 'Hope Chapel',
        })}
        {field('slug', 'Link', {
          ...LINK,
          hideLabel: true,
          says: 'Organisation link',
          lead: `${host}/give/`,
          maxLength: 40,
          onChangeText: register.typeSlug,
        })}
        <PullRow
          title="Kind"
          options={GIVING_ORG_TYPES.map((type) => ({
            label: TYPES[type],
            on: form.type === type,
            onPress: () => set('type', type),
          }))}
        />
      </Section>
      <Section {...under(['description'])}>
        {field('description', 'About', {
          says: 'A line or two about you',
          hideLabel: true,
          multiline: true,
          maxLength: ABOUT,
          room: ABOUT - form.description.length,
          placeholder: 'A line or two about you',
        })}
      </Section>
      <Section
        name="Contact for TipMe"
        {...under(
          ['contactName', 'contactEmail', 'contactPhone'],
          'People who give don’t see this.',
        )}
      >
        {field('contactName', 'Name', {
          says: 'Contact name',
          maxLength: 80,
          autoCapitalize: 'words',
          textContentType: 'name',
        })}
        {field('contactEmail', 'Email', {
          ...LINK,
          maxLength: 254,
          keyboardType: 'email-address',
          autoComplete: 'email',
          textContentType: 'emailAddress',
        })}
        {field('contactPhone', 'Phone', {
          maxLength: 32,
          keyboardType: 'phone-pad',
          textContentType: 'telephoneNumber',
          placeholder: 'Optional',
        })}
      </Section>
    </Screen>
  );
}
