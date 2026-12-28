import type { ReactNode } from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import {
  givingInside,
  givingPartOf,
  givingPartsFor,
  type GivingInside,
  type GivingPart,
} from '@/lib/redesign-giving';
import { GivingAsks } from './asks';
import { GivingBranches } from './branches';
import { GivingCats } from './cats';
import { GivingCheck } from './check';
import { GivingCodes } from './codes';
import { GivingDetails } from './details';
import { GivingGifts } from './gifts';
import { GivingGiven } from './given';
import { GivingHub } from './hub';
import { GivingLog } from './log';
import { GivingLook } from './look';
import { GivingMoney } from './money';
import { WithOrganisation, type Opened } from './page';
import { GivingPeople } from './people';
import { placeOf } from './places';
import { GivingPlan } from './plan';
import { PrintCodes } from './print';
import { GiftReceiptPage } from './receipt';
import { GivingReports } from './reports';

type Asked = {
  part: GivingPart;
  inside: GivingInside | null;
  /** The bank itself, or how gifts reach them: its sheet is open at once. */
  open: 'bank' | 'route' | null;
};
const INSIDES: readonly string[] = ['check', 'look', 'ask'];

/** What an address asks for: the website's own names, today's and the older ones mails still use. */
export function askedPlace(name: string | undefined): Asked | null {
  if (!name) return null;
  if (INSIDES.includes(name))
    return { part: 'details', inside: name as GivingInside, open: null };
  const part = givingPartOf(`#${name}`);
  return (
    part && {
      part,
      inside: givingInside(`#${name}`),
      open: name === 'bank' || name === 'route' ? name : null,
    }
  );
}

type Params = {
  org?: string;
  organisation?: string;
  part?: string;
  gift?: string;
};

/** Giving's one address: its first page, or the part named in it, pushed over what was open. */
export function Giving() {
  const asked = useLocalSearchParams<Params>();
  const org = asked.org ?? asked.organisation;
  const place = askedPlace(asked.part);
  return place ? (
    <GivingPlace org={org} place={place} gift={asked.gift} />
  ) : (
    <GivingHub org={org} gift={asked.gift} />
  );
}

/** An older address of one part (`/dashboard/giving/transactions`), which mails still lead to. */
export function GivingOld({ part }: { part: GivingPart }) {
  const asked = useLocalSearchParams<Params & { giftId?: string }>();
  return (
    <GivingPlace
      org={asked.org ?? asked.organisation}
      place={{ part, inside: null, open: null }}
      gift={asked.giftId ?? asked.gift}
    />
  );
}

/** Printing the codes: every one, or the one at `code`'s path. */
export function GivingPrint() {
  const { org, code } = useLocalSearchParams<{ org?: string; code?: string }>();
  return (
    <WithPart org={org} part="codes">
      {({ organisation }) => (
        <PrintCodes organisation={organisation} only={code} />
      )}
    </WithPart>
  );
}

/** One gift's receipt. */
export function GivingReceipt() {
  const { org, organisation, giftId } = useLocalSearchParams<
    Params & { giftId: string }
  >();
  return (
    <WithPart org={org ?? organisation} part="gifts">
      {(opened) => (
        <GiftReceiptPage organisation={opened.organisation} giftId={giftId} />
      )}
    </WithPart>
  );
}

/** A part of the organisation, for someone whose role may see it. */
function WithPart({
  org,
  part,
  children,
}: {
  org: string | undefined;
  part: GivingPart;
  children: (opened: Opened) => ReactNode;
}) {
  return (
    <WithOrganisation org={org}>
      {(opened) =>
        givingPartsFor(opened.organisation.role).some(
          ({ id }) => id === part,
        ) ? (
          children(opened)
        ) : (
          // Not theirs to see: what they may see is on the first page.
          <Redirect href={placeOf(opened.organisation.id) as never} />
        )
      }
    </WithOrganisation>
  );
}

const GivingPlace = ({
  org,
  place,
  gift,
}: {
  org: string | undefined;
  place: Asked;
  gift?: string;
}) => (
  <WithPart org={org} part={place.part}>
    {(opened) => (
      <Part
        key={opened.organisation.id}
        {...opened}
        place={place}
        gift={gift}
      />
    )}
  </WithPart>
);

function Part({
  organisation,
  page,
  place,
  gift,
}: Opened & { place: Asked; gift?: string }) {
  switch (place.part) {
    case 'gifts':
      return <GivingGifts organisation={organisation} giftId={gift} />;
    case 'given':
      return <GivingGiven organisation={organisation} />;
    case 'money':
      return (
        <GivingMoney
          organisation={organisation}
          page={page}
          toBank={place.open === 'bank'}
        />
      );
    case 'cats':
      return <GivingCats organisation={organisation} />;
    case 'branches':
      return <GivingBranches organisation={organisation} page={page} />;
    case 'codes':
      return <GivingCodes organisation={organisation} />;
    case 'people':
      return <GivingPeople organisation={organisation} />;
    case 'reports':
      return <GivingReports organisation={organisation} />;
    case 'log':
      return <GivingLog organisation={organisation} />;
    case 'plan':
      return <GivingPlan organisation={organisation} page={page} />;
    case 'details': {
      const opened = { organisation, page };
      if (place.inside === 'check') return <GivingCheck {...opened} />;
      if (place.inside === 'look') return <GivingLook {...opened} />;
      if (place.inside === 'ask') return <GivingAsks {...opened} />;
      return <GivingDetails {...opened} toRoute={place.open === 'route'} />;
    }
  }
}
