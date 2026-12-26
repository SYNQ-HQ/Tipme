'use client';
import { useState } from 'react';
import type { BusinessDetail, MemberRow } from '@tipme/contracts';
import type { useStaff } from '@/components/dashboard-poster/business/use-business-poster';
import { useOnline } from '@/components/use-online';
import { setMemberShift, shiftProblem } from '@/lib/business/shifts-api';
import { Bone, LoadFailedCard } from './parts';
import { Problem, Switch } from './settings-parts';

export type Staff = ReturnType<typeof useStaff>;

/** The team is loading, or didn't: the same words wherever it is listed. */
export function StaffWait({ staff }: { staff: Staff }) {
  return staff.members === null ? (
    <LoadFailedCard onRetry={async () => staff.reload()} />
  ) : (
    <div role="status" className="dr-panel dr-bones">
      <span className="sr-only">Loading your team</span>
      <Bone height={44} />
      <Bone height={44} />
      <Bone height={44} />
    </div>
  );
}

/** Who is on today, one switch each. Customers see people who are on first. */
export function BusinessToday({
  business,
  staff,
}: {
  business: BusinessDetail;
  staff: Staff;
}) {
  const { members } = staff;
  if (!members) return <StaffWait staff={staff} />;
  if (members.length === 0)
    return (
      <section className="dr-card">
        <p className="dr-lead">Nobody works here on TipMe yet</p>
        <div className="dr-acts">
          <a className="dr-btn dr-btn--white dr-btn--small" href="#team">
            Invite staff
          </a>
        </div>
      </section>
    );
  const free = business.freeLimits?.applies ? business.freeLimits : null;
  const open = business.status === 'verified';
  return (
    <div className="dr-setcol">
      {!open && (
        <p className="dr-biz__cap">
          Shifts start once {business.name} is{' '}
          {business.status === 'suspended' ? 'back on' : 'verified'}.
        </p>
      )}
      {business.locations
        .filter((place) => !place.closed)
        .map((place) => {
          const paused = free?.pausedLocationIds.includes(place.id);
          const here = members.filter(
            (person) =>
              person.locationId === place.id &&
              // Someone paused can't start; one still on can be ended.
              (person.onShift ||
                !free?.pausedMemberIds.includes(person.memberId)),
          );
          return (
            <section
              key={place.id}
              className="dr-panel dr-setlist"
              aria-label={place.name}
            >
              <h2>{place.name}</h2>
              {paused ? (
                <p className="dr-soft dr-biz__line">
                  Not taking tips. Free covers{' '}
                  {free!.locationLimit === 1
                    ? 'one place'
                    : `${free!.locationLimit} places`}
                  .
                </p>
              ) : here.length === 0 ? (
                <p className="dr-soft dr-biz__line">
                  Nobody works here on TipMe yet.
                </p>
              ) : (
                here.map((person) => (
                  <Person
                    key={person.memberId}
                    businessId={business.id}
                    person={person}
                    open={open}
                    onChanged={staff.reload}
                  />
                ))
              )}
            </section>
          );
        })}
      <p className="dr-biz__cap">Customers see people who are on first.</p>
    </div>
  );
}

function Person({
  businessId,
  person,
  open,
  onChanged,
}: {
  businessId: string;
  person: MemberRow;
  open: boolean;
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
    if (busy) return;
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
      <Switch
        title={person.shownName}
        on={on}
        disabled={!online || (!on && !open)}
        onChange={(next) => void change(next)}
      />
      <Problem text={problem} />
    </>
  );
}
