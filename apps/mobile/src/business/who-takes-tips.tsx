import { useNavigation } from 'expo-router';
import { useState } from 'react';
import type { BusinessFreeLimits, MemberRow } from '@tipme/contracts';
import { saveFreeLimits } from '@/lib/business/setup-api';
import {
  freeChoiceProblem,
  pickLine,
  startingPick,
  togglePick,
} from '@/lib/redesign-business';
import { Icon } from '~/ui/icon';
import { ListPick, ListRow, Section } from '~/ui/list';
import { LoadFailed, Problem, RowBones } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { inBusiness, type InBusiness } from './place';
import { useRun } from './sheets';

const TITLE = 'Who takes tips on Free';

/** Who takes tips while the business is on Free: one place, and the people there Free covers. */
export const WhoTakesTips = inBusiness(TITLE, Drawn);

function Drawn(here: InBusiness) {
  const { business, staff } = here;
  const free = business.freeLimits;
  if (free && staff.members)
    return <Pick here={here} free={free} members={staff.members} />;
  return (
    <Screen title={TITLE} small>
      {staff.members === null ? (
        <LoadFailed onRetry={async () => staff.reload()} />
      ) : (
        free && (
          <Section>
            <RowBones rows={4} label="Loading your team" />
          </Section>
        )
      )}
    </Screen>
  );
}

function Pick({
  here: { business, page },
  free,
  members,
}: {
  here: InBusiness;
  free: BusinessFreeLimits;
  members: MemberRow[];
}) {
  const t = useTheme();
  const navigation = useNavigation();
  // Owners take no spot, so the API lists them neither as covered nor as paused.
  const staff = members.filter((person) =>
    [...free.memberIds, ...free.pausedMemberIds].includes(person.memberId),
  );
  const places = business.locations.filter((place) => !place.closed);
  const [placeId, setPlaceId] = useState(
    free.locationId ?? places[0]?.id ?? '',
  );
  const [picked, setPicked] = useState(() =>
    startingPick(free, placeId, staff),
  );
  const { busy, problem, setProblem, go } = useRun();
  const at = staff.filter((person) => person.locationId === placeId);
  const full = picked.length >= free.staffLimit;
  const save = () =>
    void go(async () => {
      const result = await saveFreeLimits(business.id, {
        locationId: placeId,
        memberIds: picked,
      });
      if (!result.ok) {
        buzz.refused();
        return freeChoiceProblem(result.code, result.availableFrom);
      }
      buzz.done();
      page.onChange(result.data);
      say('Saved');
      navigation.getParent()?.goBack();
    });
  return (
    <Screen
      title={TITLE}
      small
      held={busy}
      testID="business-free-choice"
      act={{
        label: 'Save',
        main: true,
        disabled: picked.length === 0 || busy,
        onPress: save,
      }}
    >
      {places.length > 1 && (
        <ListPick
          name="At which place"
          options={places.map((place) => ({
            id: place.id,
            label: place.name,
            disabled: busy,
          }))}
          value={placeId}
          onChange={(id) => {
            setPlaceId(id);
            setPicked(startingPick(free, id, staff));
            setProblem('');
          }}
        />
      )}
      <Section
        name={`Up to ${free.staffLimit} ${free.staffLimit === 1 ? 'person' : 'people'}`}
        end={`${picked.length} of ${free.staffLimit} chosen`}
        foot={pickLine(free)}
      >
        {at.length > 0 ? (
          at.map((person) => {
            const on = picked.includes(person.memberId);
            return (
              <ListRow
                key={person.memberId}
                title={person.shownName}
                role="checkbox"
                selected={on}
                disabled={busy || (!on && full)}
                onPress={() => {
                  buzz.step();
                  setPicked(
                    togglePick(picked, person.memberId, free.staffLimit),
                  );
                  setProblem('');
                }}
                end={
                  on && <Icon name="check" color={t.link} size={17} width={3} />
                }
              />
            );
          })
        ) : (
          <ListRow title="Nobody works here on TipMe yet" ink="quiet" />
        )}
      </Section>
      <Problem>{problem}</Problem>
    </Screen>
  );
}
