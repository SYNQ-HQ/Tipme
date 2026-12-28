import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useBusinessSteps } from '@/app/sign-up/use-business-steps';
import { ImagePicker } from '@/components/image-picker/image-picker';
import type { SetupField } from '@/lib/business/setup-form';
import { Field } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { PRESSED } from './form';
import {
  JoinActs,
  JoinCard,
  JoinLede,
  JoinNote,
  JoinTitle,
  JoinWait,
} from './join';

/** Business sign up's two steps: the business, then its first place. */
export function BusinessSteps({
  onStepChange,
  top,
}: {
  onStepChange: (step: 'business' | 'location') => void;
  top: ReactNode;
}) {
  const t = useTheme();
  const {
    account,
    step,
    setStep,
    host,
    form,
    set,
    setSlugTyped,
    logo,
    setLogo,
    errors,
    formError,
    busy,
    toLocation,
    send,
  } = useBusinessSteps({ onStepChange });
  if (!account) return <JoinWait label="Loading your account" />;

  const peek = busy
    ? 'busy'
    : formError
      ? 'oops'
      : Object.keys(errors).length > 0
        ? 'wonder'
        : 'glad';
  const field = (
    key: keyof typeof form,
    label: string,
    error: SetupField,
    more: Partial<ComponentProps<typeof Field>> = {},
  ) => (
    <Field
      key={key}
      label={label}
      value={form[key]}
      problem={errors[error] ?? null}
      onChangeText={(value) => set(key, value)}
      {...more}
    />
  );
  const address = {
    autoCapitalize: 'none',
    autoCorrect: false,
    autoComplete: 'off',
  } as const;

  if (step === 'business')
    return (
      <JoinCard peek={peek}>
        {top}
        <JoinTitle>Your business</JoinTitle>
        <JoinLede>
          Customers see this on your page and QR codes. You can change it later.
        </JoinLede>
        {field('name', 'Business name', 'name', {
          maxLength: 80,
          textContentType: 'organizationName',
        })}
        {field('slug', 'Link', 'slug', {
          ...address,
          lead: `${host}/b/`,
          maxLength: 40,
          onChangeText: (value) => {
            setSlugTyped((typed) => ({ ...typed, business: true }));
            set('slug', value.toLowerCase());
          },
        })}
        <Txt
          kind="small"
          weight={600}
          color={t.sheetInk}
          style={{ marginTop: 16 }}
        >
          Logo, if you have one
        </Txt>
        <ImagePicker
          kind="logo"
          keepAlpha
          hasImage={logo !== null}
          tile={
            <View style={[styles.logo, { backgroundColor: t.sheetTile }]}>
              {logo ? (
                <Image
                  source={(logo as unknown as { uri: string }).uri}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                />
              ) : (
                <Icon name="camera" color={t.sheetQuiet} />
              )}
            </View>
          }
          limits="JPEG, PNG or WebP, up to 5 MB."
          // Kept here, and sent once the business is made.
          onSave={async (picture) => {
            setLogo(picture as File);
            return { ok: true };
          }}
        />
        <JoinActs>
          <Button
            label="Continue"
            kind="purple"
            full
            onPress={() => toLocation(PRESSED)}
          />
        </JoinActs>
      </JoinCard>
    );

  return (
    <JoinCard peek={peek}>
      {top}
      <JoinTitle>Where do customers find you?</JoinTitle>
      <JoinLede>
        Start with one place. You can add more once TipMe has checked your
        business.
      </JoinLede>
      {field('locationName', 'Place name', 'location.name', { maxLength: 60 })}
      {field('locationSlug', 'Link', 'location.slug', {
        ...address,
        lead: `/b/${form.slug}/`,
        maxLength: 30,
        onChangeText: (value) => {
          setSlugTyped((typed) => ({ ...typed, location: true }));
          set('locationSlug', value.toLowerCase());
        },
      })}
      {field('address', 'Street address', 'location.address', {
        maxLength: 200,
        textContentType: 'fullStreetAddress',
        autoComplete: 'street-address',
      })}
      <Txt
        kind="card"
        color={t.sheetInk}
        accessibilityRole="header"
        style={{ marginTop: 22 }}
      >
        For TipMe only
      </Txt>
      {field('ownerName', 'Your name', 'contactName', {
        maxLength: 60,
        textContentType: 'name',
        autoComplete: 'name',
      })}
      {field('contactPhone', 'Phone, if you like', 'contactPhone', {
        maxLength: 32,
        keyboardType: 'phone-pad',
        textContentType: 'telephoneNumber',
        autoComplete: 'tel',
        hint: 'Customers don’t see your name, email or phone.',
      })}
      {formError !== '' && <JoinNote tone="bad">{formError}</JoinNote>}
      <JoinActs>
        <Button
          label={busy ? 'Sending' : 'Send to TipMe'}
          kind="purple"
          full
          busy={busy}
          onPress={() => void send(PRESSED)}
        />
        <Button
          label="Back"
          kind="quiet"
          full
          disabled={busy}
          onPress={() => setStep('business')}
        />
      </JoinActs>
    </JoinCard>
  );
}

const styles = StyleSheet.create({
  logo: {
    width: 72,
    height: 72,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
