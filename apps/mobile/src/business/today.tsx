import { useState } from 'react';
import type { MemberRow } from '@tipme/contracts';
import { useStaff } from '@/components/dashboard-poster/business/use-business-poster';
import { useOnline } from '@/components/use-online';
import { setMemberShift, shiftProblem } from '@/lib/business/shifts-api';
import { LoadFailed, Problem, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Quiet } from '~/withdraw/parts';
import { usePull } from './again';
import type { PartProps } from './page';
import {
  Caption,
  Lead,
  limitsNow,
  ListPanel,
  PanelBones,
  partHref,
  placesCovered,
} from './parts';

export type Staff = ReturnType<typeof useStaff>;

/** The team is loading, or didn't: the same words wherever it is listed. */
export const StaffWait = ({ staff }: { staff: Staff }) =>
  staff.members === null ? (
    <LoadFailed onRetry={async () => staff.reload()} />
  ) : (
    <PanelBones label="Loading your team" heights={[44, 44, 44]} />
  );

/** Who is on today, one switch each. Customers see people who are on first. */
export function BusinessToday({ business }: PartProps) {
  const staff = useStaff(business);
  usePull(staff.reload);
  const { members } = staff;
  if (!members) return <StaffWait staff={staff} />;
  if (members.length === 0)
    return (
      <Lead title="Nobody works here on TipMe yet">
        <Button
          label="Invite staff"
          kind="white"
          small
          href={partHref(business.id, 'team')}
        />
      </Lead>
    );
  const free = limitsNow(business);
  const open = business.status === 'verified';
  return (
    <>
      {!open && (
        <Caption>
          {`Shifts start once ${business.name} is ${business.status === 'suspended' ? 'back on' : 'verified'}.`}
        </Caption>
      )}
      {business.locations
        .filter((place) => !place.closed)
        .map((place) => {
          const here = members.filter(
            (person) =>
              person.locationId === place.id &&
              // Someone paused can't start; one still on can be ended.
              (person.onShift ||
                !free?.pausedMemberIds.includes(person.memberId)),
          );
          return (
            <ListPanel key={place.id} title={place.name}>
              {free?.pausedLocationIds.includes(place.id) ? (
                <Quiet>{placesCovered(free)}</Quiet>
              ) : here.length === 0 ? (
                <Quiet>Nobody works here on TipMe yet.</Quiet>
              ) : (
                here.map((person, i) => (
                  <Person
                    key={person.memberId}
                    businessId={business.id}
                    person={person}
                    open={open}
                    first={i === 0}
                    onChanged={staff.reload}
                  />
                ))
              )}
            </ListPanel>
          );
        })}
      <Caption>Customers see people who are on first.</Caption>
    </>
  );
}

function Person({
  businessId,
  person,
  open,
  first,
  onChanged,
}: {
  businessId: string;
  person: MemberRow;
  open: boolean;
  first: boolean;
  onChanged: () => void;
}) {
  const online = useOnline();
  // This press, until the team is read again (the person may start or end a shift too).
  const [pressed, setPressed] = useState<{ of: MemberRow; on: boolean } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const on = pressed?.of === person ? pressed.on : person.onShift;
  const change = async (next: boolean) => {
    // The switch moves at once; the answer then sets it, or puts it back.
    setPressed({ of: person, on: next });
    setBusy(true);
    setProblem('');
    const result = await setMemberShift(businessId, person.memberId, next);
    setBusy(false);
    if (result.ok) {
      setPressed({ of: person, on: result.data.onShift });
      onChanged();
    } else {
      setPressed(null);
      setProblem(shiftProblem(result));
    }
  };
  return (
    <>
      <SwitchRow
        on="sheet"
        first={first}
        label={person.shownName}
        value={on}
        busy={busy}
        disabled={!online || (!on && !open)}
        onChange={(next) => void change(next)}
      />
      <Problem>{problem}</Problem>
    </>
  );
}
