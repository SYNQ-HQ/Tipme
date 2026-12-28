import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  BusinessDetail,
  BusinessFreeLimits,
  MemberRow,
} from '@tipme/contracts';
import { saveFreeLimits } from '@/lib/business/setup-api';
import {
  freeChoiceProblem,
  pickLine,
  startingPick,
  togglePick,
} from '@/lib/redesign-business';
import { Quiet } from '~/withdraw/parts';
import { Icon } from '~/ui/icon';
import { Choices, Problem } from '~/ui/parts';
import { buzz, Press } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Legend } from './parts';
import { SheetActs, Step, useRun } from './sheets';

/** Who takes tips while the business is on Free: one place, and the people there Free covers. */
export function FreeChoice({
  business,
  free,
  members,
  onSaved,
}: {
  business: BusinessDetail;
  free: BusinessFreeLimits;
  members: MemberRow[];
  onSaved: (next: BusinessDetail) => void;
}) {
  const t = useTheme();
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
  const here = staff.filter((person) => person.locationId === placeId);
  const full = picked.length >= free.staffLimit;
  const save = () =>
    go(async () => {
      const result = await saveFreeLimits(business.id, {
        locationId: placeId,
        memberIds: picked,
      });
      if (!result.ok)
        return freeChoiceProblem(result.code, result.availableFrom);
      onSaved(result.data);
    });
  return (
    <Step title="Who takes tips on Free?" busy={busy}>
      <Legend>At which place</Legend>
      <Choices
        label="At which place"
        options={places.map((place) => ({ id: place.id, label: place.name }))}
        value={placeId}
        onChange={(id) => {
          setPlaceId(id);
          setPicked(startingPick(free, id, staff));
          setProblem('');
        }}
      />
      <Legend>
        {`Up to ${free.staffLimit} ${free.staffLimit === 1 ? 'person' : 'people'}`}
      </Legend>
      {here.map((person) => (
        <Check
          key={person.memberId}
          label={person.shownName}
          on={picked.includes(person.memberId)}
          disabled={!picked.includes(person.memberId) && full}
          onPress={() => {
            setPicked(togglePick(picked, person.memberId, free.staffLimit));
            setProblem('');
          }}
        />
      ))}
      {here.length === 0 && <Quiet>Nobody works here on TipMe yet.</Quiet>}
      <Txt
        weight={700}
        color={t.sheetInk}
        accessibilityLiveRegion="polite"
        style={{ marginTop: 10 }}
      >
        {`${picked.length} of ${free.staffLimit} chosen`}
      </Txt>
      <Quiet>{pickLine(free)}</Quiet>
      <Problem>{problem}</Problem>
      <SheetActs
        main="Save"
        busy={busy}
        disabled={picked.length === 0}
        onMain={() => void save()}
      />
    </Step>
  );
}

/** One of several that may each be on. The kit has only choices of one. */
function Check({
  label,
  on,
  disabled,
  onPress,
}: {
  label: string;
  on: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      give={0.99}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={() => {
        buzz.step();
        onPress();
      }}
      style={[styles.check, disabled ? { opacity: 0.62 } : null]}
    >
      <View style={[styles.box, on ? styles.boxOn : null]}>
        {on && <Icon name="check" color={BRAND.white} size={14} width={3} />}
      </View>
      <Txt weight={600} color={t.sheetInk} style={{ flex: 1 }}>
        {label}
      </Txt>
    </Press>
  );
}

const styles = StyleSheet.create({
  check: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 6,
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#8b8596',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { borderColor: BRAND.purple, backgroundColor: BRAND.purple },
});
