import type { TextInputProps } from 'react-native';
import { GIVING_ORG_TYPES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  draftOf,
  useGivingProfile,
  type ProfileDraft,
} from '@/app/dashboard/giving/sections/use-giving-profile';
import { profileWords } from '@/lib/redesign-giving-details';
import { whyNot } from '@/lib/redesign-giving-start';
import { PRESSED } from '~/account/form';
import { EditPage } from '~/page/edit';
import { ListField, ListRow, Section, ValueRow } from '~/ui/list';
import { buzz } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { say } from '~/ui/toast';
import { inGiving, type InGiving } from './place';
import { LINK } from './purposes';

const { types: TYPES, checkFields: CHECK_FIELDS } = GIVING_COPY.setup;
/** The contract's own. */
const ABOUT = 500;
type Typed = Exclude<keyof ProfileDraft, 'type'>;

/** What this page changes of the organisation, and what is wrong with it. The rest of it is sent as it was. */
function useDetails(
  { organisation, page }: InGiving,
  keys: (keyof ProfileDraft)[],
) {
  const form = useGivingProfile({ organisation, onChange: page.onChange });
  const { draft, setDraft, errors, line, busy, save } = form;
  const was = draftOf(organisation);
  const failed = line.tone === 'error' ? line.text : '';
  // Something the server has against a part that isn't on this page still has to be said.
  const elsewhere = Object.keys(errors).some(
    (key) => !keys.includes(key as keyof ProfileDraft),
  );
  const refused =
    failed && failed !== CHECK_FIELDS
      ? `We couldn’t save it. ${whyNot(failed)}`
      : elsewhere
        ? 'We couldn’t save it. Look over your name and your contact for TipMe.'
        : '';
  return {
    form,
    /** What is wrong with these, in words. */
    wrong: (...some: Typed[]) =>
      some
        .map((key) => profileWords(key, errors[key]))
        .filter(Boolean)
        .join(' '),
    refused,
    field: (key: Typed) => ({
      value: draft[key],
      editable: !busy,
      wrong: Boolean(profileWords(key, errors[key])),
      onChangeText: (next: string) =>
        setDraft((now) => ({
          ...now,
          [key]: key === 'slug' ? next.toLowerCase() : next,
        })),
    }),
    edit: {
      changed: keys.some((key) => draft[key] !== was[key]),
      busy,
      save: async () => {
        const saved = await save(PRESSED as Parameters<typeof save>[0]);
        if (saved) {
          buzz.done();
          say('Saved');
        }
        return saved;
      },
    },
  };
}

/** The words on its page; and its name and kind, which TipMe checks. */
export const About = inGiving('About', AboutThem, { part: 'details' });

function AboutThem(here: InGiving) {
  const { organisation } = here;
  const { form, wrong, refused, field, edit } = useDetails(here, [
    'description',
    'name',
    'slug',
    'type',
  ]);
  const { canRename, pending, draft, setDraft, host } = form;
  const about = [wrong('description'), refused].filter(Boolean).join(' ');
  const names = wrong('name', 'slug');
  return (
    <EditPage title="About" {...edit} testID="giving-about">
      <Section foot={about} bad>
        <ListField
          label="About"
          hideLabel
          multiline
          maxLength={ABOUT}
          room={ABOUT - draft.description.length}
          placeholder="A line or two people read on your page"
          {...field('description')}
        />
      </Section>
      {canRename ? (
        <Section
          foot={names || 'You can change these until TipMe has checked you.'}
          bad={names !== ''}
        >
          <ListField
            label="Name"
            maxLength={80}
            autoCapitalize="words"
            {...field('name')}
          />
          <ListField
            {...LINK}
            label="Link"
            hideLabel
            lead={`${host}/give/`}
            {...field('slug')}
            maxLength={40}
          />
          <PullRow
            title="Kind"
            options={GIVING_ORG_TYPES.map((type) => ({
              label: TYPES[type],
              on: draft.type === type,
              onPress: () => setDraft((now) => ({ ...now, type })),
            }))}
          />
        </Section>
      ) : (
        <Section
          foot={
            pending
              ? 'Only the owner can change these.'
              : 'TipMe checked these.'
          }
        >
          {[
            <ValueRow key="name" label="Name">
              {organisation.name}
            </ValueRow>,
            <ValueRow key="kind" label="Kind">
              {TYPES[organisation.type]}
            </ValueRow>,
            !pending && (
              <ListRow
                key="ask"
                title="Ask to change these"
                href="/dashboard/help"
              />
            ),
          ].filter(Boolean)}
        </Section>
      )}
    </EditPage>
  );
}

const CONTACT: [Typed, { label: string } & TextInputProps][] = [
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
      ...LINK,
      label: 'Email',
      maxLength: 254,
      keyboardType: 'email-address',
      autoComplete: 'email',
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

/** Whom TipMe writes to about it. */
export const Contact = inGiving('Contact for TipMe', ForTipMe, {
  part: 'details',
  rows: 3,
});

function ForTipMe(here: InGiving) {
  const keys = CONTACT.map(([key]) => key);
  const { wrong, refused, field, edit } = useDetails(here, keys);
  const bad = [wrong(...keys), refused].filter(Boolean).join(' ');
  return (
    <EditPage title="Contact for TipMe" {...edit} testID="giving-contact">
      <Section foot={bad || 'People who give don’t see this.'} bad={bad !== ''}>
        {CONTACT.map(([key, more]) => (
          <ListField key={key} {...more} {...field(key)} />
        ))}
      </Section>
    </EditPage>
  );
}
