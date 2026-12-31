import { useRef } from 'react';
import type { TextInputProps } from 'react-native';
import {
  useDetailsForm,
  type DetailsDraft,
} from '@/app/dashboard/business/sections/use-details';
import { PRESSED } from '~/account/form';
import { EditPage } from '~/page/edit';
import { ListField, Section } from '~/ui/list';
import { buzz } from '~/ui/press';
import { say } from '~/ui/toast';
import { inBusiness, type InBusiness } from './place';
import { WEB_HOST } from './sign-picture';

type Row = [
  keyof DetailsDraft,
  { label: string; lead?: string; hideLabel?: boolean } & TextInputProps,
];
const TYPED = {
  autoCapitalize: 'none',
  autoCorrect: false,
  spellCheck: false,
} as const;
const CONTACT: Row[] = [
  [
    'contactName',
    {
      label: 'Name',
      maxLength: 80,
      autoCapitalize: 'words',
      textContentType: 'name',
    },
  ],
  [
    'contactEmail',
    {
      ...TYPED,
      label: 'Email',
      maxLength: 254,
      keyboardType: 'email-address',
      textContentType: 'emailAddress',
    },
  ],
  [
    'contactPhone',
    {
      label: 'Phone',
      maxLength: 32,
      keyboardType: 'phone-pad',
      textContentType: 'telephoneNumber',
      placeholder: 'Optional',
    },
  ],
];
const NAME: Row[] = [
  ['name', { label: 'Name', maxLength: 80, autoCapitalize: 'words' }],
  [
    'slug',
    {
      ...TYPED,
      label: 'Link',
      hideLabel: true,
      lead: `${WEB_HOST}/b/`,
      maxLength: 40,
    },
  ],
];

/** Whom TipMe writes to about the business. */
export const Contact = inBusiness(
  'Contact for TipMe',
  (here) => (
    <Edit
      here={here}
      title="Contact for TipMe"
      rows={CONTACT}
      foot="Customers don’t see this."
    />
  ),
  { rows: 3 },
);
/** Its name and link, for as long as TipMe hasn't checked them. */
export const NameAndLink = inBusiness(
  'Name and link',
  (here) => (
    <Edit
      here={here}
      title="Name and link"
      rows={NAME}
      foot="The link can’t change once TipMe has checked it."
    />
  ),
  { rows: 2 },
);

function Edit({
  here: { business, page },
  title,
  rows,
  foot,
}: {
  here: InBusiness;
  title: string;
  rows: readonly Row[];
  foot: string;
}) {
  const kept = useRef(false);
  const form = useDetailsForm(business, (next) => {
    kept.current = true;
    page.onChange(next);
  });
  const { draft, errors, line, busy } = form;
  // What there was when this opened: what is typed is compared with it.
  const was: DetailsDraft = {
    name: business.name,
    slug: business.slug,
    contactName: business.contact.name,
    contactEmail: business.contact.email,
    contactPhone: business.contact.phone ?? '',
  };
  const wrong = [
    ...rows.map(([key]) => errors[key]),
    line.tone === 'error' ? line.text : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <EditPage
      title={title}
      changed={rows.some(([key]) => draft[key] !== was[key])}
      busy={busy}
      save={async () => {
        kept.current = false;
        await form.save(PRESSED as Parameters<typeof form.save>[0]);
        if (kept.current) {
          buzz.done();
          say('Saved');
        }
        return kept.current;
      }}
      testID="business-edit"
    >
      <Section foot={wrong || foot} bad={wrong !== ''}>
        {rows.map(([key, field]) => (
          <ListField
            key={key}
            {...field}
            value={draft[key]}
            editable={!busy}
            onChangeText={(text) =>
              form.type(key, key === 'slug' ? text.toLowerCase() : text)
            }
          />
        ))}
      </Section>
    </EditPage>
  );
}
