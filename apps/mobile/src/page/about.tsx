import { useState } from 'react';
import {
  aboutFrom,
  useAbout,
} from '@/app/dashboard/settings/sections/use-my-page';
import { useRecipient } from '@/components/account/recipient-context';
import { PRESSED } from '~/account/form';
import { Elsewhere } from '~/settings/parts';
import { ListField, ListSwitch, Section } from '~/ui/list';
import { Problem } from '~/ui/parts';
import { EditPage } from './edit';

const BIO = 280;

export function About() {
  const { profile } = useRecipient();
  const saved = aboutFrom(profile);
  const [form, setForm] = useState(saved);
  const { live, errors, busy, set, save } = useAbout(form, setForm);
  const wrong = [errors.displayName, errors.role].filter(Boolean).join(' ');
  return (
    <EditPage
      title="Name and bio"
      changed={JSON.stringify(form) !== JSON.stringify(saved)}
      busy={busy}
      save={() => save(PRESSED)}
      testID="edit-about"
    >
      <Problem>{errors.form}</Problem>
      <Elsewhere live={live} />
      <Section foot={wrong} bad>
        <ListField
          label="Name"
          wrong={Boolean(errors.displayName)}
          maxLength={60}
          autoComplete="name"
          textContentType="name"
          value={form.displayName}
          onChangeText={set('displayName')}
        />
        <ListField
          label="What you do"
          wrong={Boolean(errors.role)}
          maxLength={60}
          placeholder="Barista at Bean There"
          value={form.role}
          onChangeText={set('role')}
        />
      </Section>
      <Section foot={errors.bio} bad>
        <ListField
          label="Bio"
          hideLabel
          wrong={Boolean(errors.bio)}
          multiline
          placeholder="Bio"
          maxLength={BIO}
          room={BIO - form.bio.length}
          value={form.bio}
          onChangeText={set('bio')}
        />
      </Section>
      <Section>
        <ListSwitch
          label="Show bio on my page"
          value={form.bioPublic}
          onChange={set('bioPublic')}
        />
        {profile.phone && (
          <ListSwitch
            label="Show phone number on my page"
            small={profile.phone}
            value={form.phonePublic}
            onChange={set('phonePublic')}
          />
        )}
      </Section>
    </EditPage>
  );
}
