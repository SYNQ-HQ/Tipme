import { useState } from 'react';
import {
  aboutFrom,
  useAbout,
} from '@/app/dashboard/settings/sections/use-my-page';
import { useRecipient } from '@/components/account/recipient-context';
import { PRESSED } from '~/account/form';
import { Field } from '~/ui/field';
import { Problem, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { say } from '~/ui/toast';
import { Elsewhere } from './parts';

export interface Job {
  open: boolean;
  onClose: () => void;
}

export function About({ open, onClose }: Job) {
  const { profile } = useRecipient();
  const [form, setForm] = useState(() => aboutFrom(profile));
  const { live, errors, busy, set, save } = useAbout(form, setForm);
  const submit = async () => {
    if (busy || !(await save(PRESSED))) return;
    say('Saved');
    onClose();
  };
  return (
    <Sheet
      open={open}
      title="Name and bio"
      busy={busy}
      onClose={onClose}
      testID="about-sheet"
      footer={
        <>
          <Problem>{errors.form}</Problem>
          <Button label="Save" full busy={busy} onPress={() => void submit()} />
        </>
      }
    >
      <Elsewhere live={live} />
      <Field
        label="Name"
        maxLength={60}
        autoComplete="name"
        textContentType="name"
        value={form.displayName}
        onChangeText={set('displayName')}
        problem={errors.displayName}
      />
      <Field
        label="What you do"
        maxLength={60}
        placeholder="Barista at Bean There"
        value={form.role}
        onChangeText={set('role')}
        problem={errors.role}
      />
      <Field
        label="Bio"
        multiline
        maxLength={280}
        value={form.bio}
        onChangeText={set('bio')}
        hint={`${form.bio.length} of 280`}
        problem={errors.bio}
      />
      <SwitchRow
        on="sheet"
        first
        label="Show my bio on my page"
        value={form.bioPublic}
        onChange={set('bioPublic')}
      />
      {profile.phone && (
        <SwitchRow
          on="sheet"
          label="Show my phone number on my page"
          small={profile.phone}
          value={form.phonePublic}
          onChange={set('phonePublic')}
        />
      )}
    </Sheet>
  );
}
