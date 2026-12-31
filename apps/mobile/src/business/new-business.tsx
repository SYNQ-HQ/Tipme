import { useNavigation, useRouter } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';
import type { TextInputProps } from 'react-native';
import { useApplyForm } from '@/app/dashboard/business/apply/use-apply-form';
import { useOnline } from '@/components/use-online';
import { businessHref } from '@/lib/business/pro-api';
import type { SetupField } from '@/lib/business/setup-form';
import { PRESSED } from '~/account/form';
import { ListField, Section } from '~/ui/list';
import { NewLogoField } from '~/ui/new-logo';
import { Alone, Notice } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';

const LINK = {
  autoCapitalize: 'none',
  autoComplete: 'off',
  autoCorrect: false,
  spellCheck: false,
  hideLabel: true,
} as const;

/** A new business, sent for TipMe to check (the board, batch 24). It opens as soon as it is sent. */
export function NewBusiness() {
  const router = useRouter();
  const navigation = useNavigation();
  const online = useOnline();
  const apply = useApplyForm();
  const { form, set, setSlugTyped, errors, formError, busy, made, host } =
    apply;
  const { logo, logoLost } = apply;
  const arrived = useEffectEvent((id: string, name: string) => {
    buzz.done();
    say(
      logoLost
        ? `We’re checking ${name}. Its logo didn’t save. Add it in Details.`
        : `Thanks. We’re checking ${name}.`,
    );
    // Its own place takes the sheet's.
    navigation.getParent()?.goBack();
    router.navigate(businessHref(id) as never);
  });
  useEffect(() => {
    if (made) arrived(made.id, made.name);
  }, [made]);
  const sorry = useEffectEvent(() => buzz.refused());
  const refused = formError !== '' || Object.keys(errors).length > 0;
  useEffect(() => {
    if (refused) sorry();
  }, [refused]);

  if (!apply.emailVerified)
    return (
      <Screen title="New business" small middle>
        <Alone
          icon="lock"
          title="Confirm your email first"
          body="TipMe uses it to reach you about the business."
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
    key: keyof typeof form,
    label: string,
    more: {
      says?: string;
      lead?: string;
      hideLabel?: boolean;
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
  const address = (key: 'slug' | 'locationSlug') => ({
    ...LINK,
    onChangeText: (text: string) => {
      setSlugTyped((typed) => ({
        ...typed,
        [key === 'slug' ? 'business' : 'location']: true,
      }));
      set(key, text.toLowerCase());
    },
  });
  /** Under a list: what is wrong in it, else what to know. */
  const under = (fields: readonly SetupField[], otherwise?: string) => {
    const wrong = fields.flatMap((one) => errors[one] ?? []).join(' ');
    return { foot: wrong || otherwise, bad: wrong !== '' };
  };
  return (
    <Screen
      title="New business"
      small
      held={busy}
      testID="business-apply"
      act={{
        label: 'Send',
        main: true,
        disabled: busy || !online || form.name.trim() === '',
        onPress: () =>
          void apply.submit(PRESSED as Parameters<typeof apply.submit>[0]),
      }}
    >
      {formError !== '' && (
        <Notice
          title="That didn’t send"
          body={`${formError} Everything you typed is still here.`}
        />
      )}
      <NewLogoField name={form.name} icon="shop" logo={logo} disabled={busy} />
      <Section
        {...under(
          ['name', 'slug'],
          'The link can’t change once TipMe has checked it.',
        )}
      >
        {field('name', 'Name', {
          says: 'Business name',
          maxLength: 80,
          autoCapitalize: 'words',
          textContentType: 'organizationName',
        })}
        {field('slug', 'Link', {
          says: 'Business link',
          lead: `${host}/b/`,
          maxLength: 40,
          ...address('slug'),
        })}
      </Section>
      <Section
        name="First place"
        {...under(['location.name', 'location.slug', 'location.address'])}
      >
        {field('locationName', 'Name', {
          says: 'Place name',
          maxLength: 60,
          autoComplete: 'off',
          autoCapitalize: 'words',
          placeholder: 'Yaba',
        })}
        {field('locationSlug', 'Link', {
          says: 'End of its link',
          lead: `…/${form.slug || 'name'}/`,
          maxLength: 30,
          ...address('locationSlug'),
        })}
        {field('address', 'Address', {
          says: 'Place address',
          maxLength: 200,
          textContentType: 'fullStreetAddress',
          placeholder: 'Street and city',
        })}
      </Section>
      <Section
        name="Contact for TipMe"
        {...under(
          ['contactName', 'contactEmail', 'contactPhone'],
          'Customers don’t see this.',
        )}
      >
        {field('contactName', 'Name', {
          says: 'Contact name',
          maxLength: 80,
          autoCapitalize: 'words',
          textContentType: 'name',
        })}
        {field('contactEmail', 'Email', {
          maxLength: 254,
          keyboardType: 'email-address',
          autoCapitalize: 'none',
          autoCorrect: false,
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
