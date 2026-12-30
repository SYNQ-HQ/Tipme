import type { BusinessDetail } from '@tipme/contracts';
import {
  useBusinessLogo,
  useDetailsForm,
  type DetailsDraft,
} from '@/app/dashboard/business/sections/use-details';
import { PRESSED } from '~/account/form';
import { ImagePicker } from '~/swaps/components/image-picker/image-picker';
import { Logo } from '~/ui/avatar';
import { Field } from '~/ui/field';
import { Pair, Panel, Problem } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Quiet, Said } from '~/withdraw/parts';
import { AddressField } from './address-field';
import type { PartProps } from './page';
import { Legend } from './parts';
import { WEB_HOST } from './sign-picture';

type Changes = {
  business: BusinessDetail;
  onChange: (next: BusinessDetail) => void;
};

/** The logo, the name and address TipMe checked, and who TipMe writes to. */
export function BusinessDetails({ business, page }: PartProps) {
  if (business.you.role !== 'owner')
    return (
      <Panel>
        <Pair label="Business name" first>
          {business.name}
        </Pair>
        <Pair label="Address on TipMe">{`${WEB_HOST}/b/${business.slug}`}</Pair>
        <Quiet>Only an owner can change these.</Quiet>
      </Panel>
    );
  return (
    <Panel>
      <BusinessLogo business={business} onChange={page.onChange} />
      <DetailsForm business={business} onChange={page.onChange} />
    </Panel>
  );
}

function BusinessLogo({ business, onChange }: Changes) {
  const { logo, busy, error, done, save, removeLogo } = useBusinessLogo(
    business,
    onChange,
  );
  return (
    <ImagePicker
      kind="logo"
      hasImage={Boolean(business.logoPath)}
      tile={<Logo name={business.name} src={logo} size={72} />}
      limits="JPEG, PNG or WebP, up to 5 MB"
      onSave={save}
      remove={{ label: 'Remove logo', onRemove: () => void removeLogo() }}
      status={done}
      error={error}
      disabled={busy}
      keepAlpha
    />
  );
}

function DetailsForm({ business, onChange }: Changes) {
  const t = useTheme();
  const { draft, errors, line, busy, save, type } = useDetailsForm(
    business,
    onChange,
  );
  const locked = business.slugLocked;
  const field = (key: keyof DetailsDraft) => ({
    value: draft[key],
    problem: errors[key],
    onChangeText: (text: string) => type(key, text),
  });
  return (
    <>
      <Field
        label="Business name"
        maxLength={80}
        editable={!locked}
        {...field('name')}
      />
      <AddressField
        label="Address on TipMe"
        lead={`${WEB_HOST}/b/`}
        maxLength={40}
        editable={!locked}
        {...field('slug')}
      />
      {locked && (
        <TextButton
          label="Ask TipMe to change your name or address."
          color={t.sheetLink}
          href="/dashboard/help"
        />
      )}
      <Legend>Contact for TipMe</Legend>
      <Quiet small>Customers don’t see this.</Quiet>
      <Field
        label="Name"
        maxLength={80}
        autoCapitalize="words"
        {...field('contactName')}
      />
      <Field
        label="Email"
        maxLength={254}
        keyboardType="email-address"
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        {...field('contactEmail')}
      />
      <Field
        label="Phone, if you like"
        maxLength={32}
        keyboardType="phone-pad"
        inputMode="tel"
        {...field('contactPhone')}
      />
      <Problem>{line.tone === 'error' ? line.text : ''}</Problem>
      <Button
        full
        kind="purple"
        label="Save"
        busy={busy}
        onPress={() => void save(PRESSED as Parameters<typeof save>[0])}
        style={{ marginTop: 16, marginBottom: 6 }}
      />
      <Said
        text={line.tone === 'status' ? line.text : ''}
        color={t.sheetQuiet}
      />
    </>
  );
}
