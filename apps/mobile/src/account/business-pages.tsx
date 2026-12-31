import { useState, type ComponentProps } from 'react';
import { useBusinessSteps } from '@/app/sign-up/use-business-steps';
import { ImagePicker } from '@/components/image-picker/image-picker';
import type { SetupField } from '@/lib/business/setup-form';
import { Flow, type FlowPage } from '~/shell/flow';
import { Logo } from '~/ui/avatar';
import { ListField, Section } from '~/ui/list';
import { Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { PRESSED } from './form';
import { StepBars, Wait } from './pieces';

const ADDRESS = {
  autoCapitalize: 'none',
  autoCorrect: false,
  autoComplete: 'off',
} as const;

type Given = {
  onStepChange: (step: 'business' | 'location') => void;
  leave: NonNullable<ComponentProps<typeof Flow>['leave']>;
};

/** Business sign up's two pages: the business, then its first place (the website's useBusinessSteps). */
export function BusinessPages(given: Given) {
  // The shared hook asks for the account once, as it starts: another try is a new start.
  const [tries, setTries] = useState(0);
  return (
    <Pages key={tries} {...given} onAgain={() => setTries((n) => n + 1)} />
  );
}

function Pages({
  onStepChange,
  leave,
  onAgain,
}: Given & { onAgain: () => void }) {
  const steps = useBusinessSteps({ onStepChange });
  const { account, step, setStep, form, set, setSlugTyped, errors, busy } =
    steps;
  if (!account)
    return (
      <Flow
        key="loading"
        leave={leave}
        onBack={leave.onPress}
        pages={[
          {
            key: 'loading',
            body: <Wait label="Loading your account" onAgain={onAgain} />,
          },
        ]}
      />
    );
  const field = (
    key: keyof typeof form,
    label: string,
    more: Partial<ComponentProps<typeof ListField>> = {},
  ) => (
    <ListField
      key={key}
      label={label}
      value={form[key]}
      onChangeText={(value) => set(key, value)}
      {...more}
    />
  );
  /** Under a list: what is wrong in it, else what to know. */
  const under = (fields: readonly SetupField[], otherwise?: string) => {
    const wrong = fields.flatMap((one) => errors[one] ?? []).join(' ');
    return { foot: wrong || otherwise, bad: wrong !== '' };
  };

  const pages: FlowPage[] = [
    {
      key: 'business',
      title: 'Your business',
      middle: <StepBars at={3} of={4} />,
      body: (
        <Screen
          lead="Customers see this on your page and QR codes."
          testID="business"
          centred
          foot={
            <Button
              label="Continue"
              kind="purple"
              full
              onPress={() => steps.toLocation(PRESSED)}
            />
          }
        >
          <ImagePicker
            kind="logo"
            badge
            keepAlpha
            hasImage={steps.logo !== null}
            tile={
              <Logo
                name={form.name || 'B'}
                src={(steps.logo as { uri?: string } | null)?.uri ?? null}
                size={104}
              />
            }
            limits="JPEG, PNG or WebP, up to 5 MB."
            // Kept here, and sent once the business is made.
            onSave={async (picture) => {
              steps.setLogo(picture as File);
              return { ok: true };
            }}
          />
          <Section
            {...under(
              ['name', 'slug'],
              'The link can’t change once TipMe has checked it.',
            )}
          >
            {field('name', 'Name', {
              maxLength: 80,
              textContentType: 'organizationName',
            })}
            {field('slug', 'Link', {
              ...ADDRESS,
              hideLabel: true,
              lead: `${steps.host}/b/`,
              maxLength: 40,
              onChangeText: (value) => {
                setSlugTyped((typed) => ({ ...typed, business: true }));
                set('slug', value.toLowerCase());
              },
            })}
          </Section>
        </Screen>
      ),
    },
  ];
  if (step === 'location')
    pages.push({
      key: 'place',
      title: 'Your first place',
      middle: <StepBars at={4} of={4} />,
      held: busy,
      body: (
        <Screen
          lead="You can add more once TipMe has checked your business."
          testID="place"
          centred
          foot={
            <Button
              label="Send to TipMe"
              kind="purple"
              full
              busy={busy}
              onPress={() => void steps.send(PRESSED)}
            />
          }
        >
          <Problem>{steps.formError}</Problem>
          <Section
            {...under(['location.name', 'location.slug', 'location.address'])}
          >
            {field('locationName', 'Name', {
              maxLength: 60,
              placeholder: 'Surulere',
            })}
            {field('address', 'Address', {
              maxLength: 200,
              placeholder: 'Street and city',
              textContentType: 'fullStreetAddress',
              autoComplete: 'street-address',
            })}
            {field('locationSlug', 'Link', {
              ...ADDRESS,
              hideLabel: true,
              lead: `/b/${form.slug}/`,
              maxLength: 30,
              onChangeText: (value) => {
                setSlugTyped((typed) => ({ ...typed, location: true }));
                set('locationSlug', value.toLowerCase());
              },
            })}
          </Section>
          <Section
            name="Contact for TipMe"
            {...under(
              ['contactName', 'contactPhone'],
              'Customers don’t see your name, email or phone.',
            )}
          >
            {field('ownerName', 'Your name', {
              maxLength: 60,
              textContentType: 'name',
              autoComplete: 'name',
            })}
            {field('contactPhone', 'Phone', {
              maxLength: 32,
              placeholder: 'Optional',
              keyboardType: 'phone-pad',
              textContentType: 'telephoneNumber',
              autoComplete: 'tel',
            })}
          </Section>
        </Screen>
      ),
    });
  return (
    <Flow
      key="steps"
      pages={pages}
      onBack={() => setStep('business')}
      leave={leave}
    />
  );
}
