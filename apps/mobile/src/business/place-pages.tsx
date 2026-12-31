import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import type { BusinessDetail, BusinessLocationView } from '@tipme/contracts';
import { closeLocation } from '@/lib/business/setup-api';
import type { SetupField } from '@/lib/business/setup-form';
import { EditPage } from '~/page/edit';
import { ListField, ListRow, Section, ValueRow } from '~/ui/list';
import { Alone } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { inBusiness, type InBusiness } from './place';
import { NoRoom } from './room';
import { FAILED, useRun } from './sheets';
import { askFirst } from './team-pages';
import { usePlaceForm } from './use-place-form';

const FIELDS: readonly SetupField[] = [
  'location.name',
  'location.slug',
  'location.address',
];
const LINK = {
  autoCapitalize: 'none',
  autoComplete: 'off',
  autoCorrect: false,
  spellCheck: false,
} as const;

/** The three fields of a place, as rows of one list, with what is wrong under it. */
function Fields({
  form,
  business,
  foot,
}: {
  form: ReturnType<typeof usePlaceForm>;
  business: BusinessDetail;
  foot?: string;
}) {
  const wrong = [
    ...FIELDS.flatMap((one) => form.errors[one] ?? []),
    form.problem,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <Section foot={wrong || foot} bad={wrong !== ''}>
      <ListField
        label="Name"
        wrong={Boolean(form.errors['location.name'])}
        value={form.name}
        maxLength={60}
        autoComplete="off"
        autoCapitalize="words"
        placeholder="Yaba"
        editable={!form.busy}
        onChangeText={form.setName}
      />
      {form.locked ? (
        <ValueRow label="Link">{`…/${business.slug}/${form.slug}`}</ValueRow>
      ) : (
        <ListField
          {...LINK}
          label="Link"
          says="End of the link"
          hideLabel
          wrong={Boolean(form.errors['location.slug'])}
          lead={`…/${business.slug}/`}
          value={form.slug}
          maxLength={30}
          editable={!form.busy}
          onChangeText={(text) => form.setSlug(text.toLowerCase())}
        />
      )}
      <ListField
        label="Address"
        wrong={Boolean(form.errors['location.address'])}
        value={form.address}
        maxLength={200}
        autoComplete="street-address"
        placeholder="Street and city"
        editable={!form.busy}
        onChangeText={form.setAddress}
      />
    </Section>
  );
}

/** A new place, on its own sheet. */
export const NewPlace = inBusiness('New place', AddPlace, { rows: 3 });

function AddPlace({ business, page, codes }: InBusiness) {
  const navigation = useNavigation();
  const { usage } = business;
  const [full, setFull] = useState(
    Boolean(usage && usage.locations.used >= usage.locations.limit),
  );
  const form = usePlaceForm({
    business,
    place: null,
    onFull: () => setFull(true),
    onSaved: (next, words) => {
      buzz.done();
      page.onChange(next);
      codes.retry();
      say(words);
      navigation.getParent()?.goBack();
    },
  });
  if (full) return <NoRoom kind="place" business={business} />;
  return (
    <Screen
      title="New place"
      small
      held={form.busy}
      testID="business-new-place"
      act={{
        label: 'Add',
        main: true,
        disabled: form.busy,
        onPress: () => void form.save(),
      }}
    >
      <Fields form={form} business={business} />
    </Screen>
  );
}

/** One place: its name and address, and closing it. */
export const EditPlace = inBusiness('Place', APlace, { rows: 3 });

function APlace(here: InBusiness) {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  const open = here.business.locations.find(
    (one) => one.id === placeId && !one.closed,
  );
  // Closed from here, it stays drawn while the page slides away.
  const [was] = useState(open);
  const place = open ?? was;
  if (!place)
    return (
      <Screen title="" small middle>
        <Alone
          icon="shop"
          title="We can’t find this place"
          body="It may be closed."
        />
      </Screen>
    );
  return <OnePlace here={here} place={place} />;
}

function OnePlace({
  here: { business, page, codes, owner },
  place,
}: {
  here: InBusiness;
  place: BusinessLocationView;
}) {
  const router = useRouter();
  const saved = (next: BusinessDetail) => {
    page.onChange(next);
    // Its code, and what is written on it, are read again.
    codes.retry();
  };
  const form = usePlaceForm({
    business,
    place,
    onFull: () => undefined,
    onSaved: (next, words) => {
      buzz.done();
      saved(next);
      say(words);
    },
  });
  const { busy, problem, go } = useRun();
  const [closed, setClosed] = useState(false);
  // Once nothing holds the page any more.
  useEffect(() => {
    if (closed) router.back();
  }, [closed, router]);
  const close = () =>
    askFirst(
      `Close ${place.name}?`,
      'Its page stops showing. The people there stay on your team.',
      'Close',
      () =>
        void go(async () => {
          const result = await closeLocation(business.id, place.id);
          if (!result.ok) {
            buzz.refused();
            return FAILED;
          }
          buzz.done();
          say(`${place.name} is closed`);
          setClosed(true);
          saved(result.data);
        }),
    );
  return (
    <EditPage
      title={place.name}
      changed={form.changed && !closed}
      busy={(form.busy || busy) && !closed}
      save={form.save}
      testID="business-place-page"
    >
      <Fields
        form={form}
        business={business}
        foot={
          form.locked
            ? 'The link stays, so printed codes keep working.'
            : undefined
        }
      />
      {owner && (
        <Section foot={problem} bad>
          <ListRow
            title="Close this place"
            ink="bad"
            busy={busy}
            onPress={close}
          />
        </Section>
      )}
    </EditPage>
  );
}
