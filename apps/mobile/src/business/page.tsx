import { Fragment, useState, type ReactNode } from 'react';
import { useLocalSearchParams } from 'expo-router';
import type { BusinessDetail } from '@tipme/contracts';
import { useBusinessPage } from '@/app/dashboard/business/use-business-page';
import {
  BUSINESS_PARTS,
  partOf,
  partsFor,
  type BusinessPart,
} from '@/lib/redesign-business';
import { LoadFailed } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { PullsHere, usePull, usePulls, useSeenAgain } from './again';
import { BusinessDetails } from './details';
import { Hub, HubTop } from './hub';
import { BusinessMoney } from './money';
import { Lead, PanelBones } from './parts';
import { BusinessPlaces } from './places';
import { PlanScreen } from './plan';
import { BusinessShare } from './share';
import { BusinessTeam } from './team';
import { BusinessToday } from './today';
import { BusinessWeekPart } from './week';

export type Page = ReturnType<typeof useBusinessPage>;
export type PartProps = { business: BusinessDetail; page: Page };

const DRAWN: Record<BusinessPart, (props: PartProps) => ReactNode> = {
  week: (props) => <BusinessWeekPart {...props} />,
  today: (props) => <BusinessToday {...props} />,
  team: (props) => <BusinessTeam {...props} />,
  places: (props) => <BusinessPlaces {...props} />,
  share: (props) => <BusinessShare {...props} />,
  money: (props) => <BusinessMoney {...props} />,
  plan: (props) => <PlanScreen {...props} />,
  details: (props) => <BusinessDetails {...props} />,
};

/**
 * Business (business.tsx on the website): what stands in its way and how each part of it stands, then
 * each part as a screen of its own (`part=`). Every read, rule and request is the website's hooks'.
 */
export function BusinessScreen() {
  // Which businesses this person runs is read once, so trying that again starts afresh.
  const [round, setRound] = useState(0);
  return <Business key={round} onAfresh={async () => setRound((n) => n + 1)} />;
}

function Business({ onAfresh }: { onAfresh: () => Promise<void> }) {
  const page = useBusinessPage();
  const { part: asked = '' } = useLocalSearchParams<{ part?: string }>();
  const wanted = partOf(asked);
  const { roles, current, detail, refresh } = page;
  const { all, reads } = usePulls();
  useSeenAgain(refresh);

  // Money is the owners' and the plan may be switched off: anyone else gets the list.
  const part =
    wanted &&
    (!detail ||
      partsFor({
        owner: detail.you.role === 'owner',
        plans: detail.plan !== undefined,
      }).some(({ id }) => id === wanted))
      ? wanted
      : null;

  let body: ReactNode;
  if (roles === null) body = <LoadFailed onRetry={onAfresh} />;
  else if (page.plan && page.missing)
    body = (
      <Lead
        title="We can’t find this business"
        body="You may not run it any more."
      >
        {current && (
          <Button
            label="See your businesses"
            kind="white"
            small
            href="/dashboard/business"
          />
        )}
      </Lead>
    );
  else if (roles && !current)
    body = (
      <Lead
        title="You don’t run a business on TipMe"
        body="Add yours so customers can tip your staff."
      >
        {page.signup && (
          <Button
            label="Create your business"
            kind="white"
            small
            href="/dashboard/business/apply"
          />
        )}
      </Lead>
    );
  else if (!detail)
    body = page.failed ? (
      <LoadFailed onRetry={async () => refresh()} />
    ) : (
      <PanelBones label="Loading your business" heights={[28, 60, 44, 44]} />
    );
  else
    // Another business starts afresh.
    body = (
      <Fragment key={detail.id}>
        {part ? (
          DRAWN[part]({ business: detail, page })
        ) : (
          <Hub business={detail} page={page} />
        )}
      </Fragment>
    );

  const title =
    BUSINESS_PARTS.find(({ id }) => id === part)?.title ?? 'Business';
  return (
    <PullsHere value={all}>
      <PullBusiness read={refresh} />
      <Screen
        testID="business"
        reads={detail ? reads : undefined}
        title={detail && !part ? undefined : title}
        lead={detail && part ? detail.name : undefined}
        top={
          detail && !part ? (
            <HubTop business={detail} logo={page.logo} />
          ) : undefined
        }
      >
        {body}
      </Screen>
    </PullsHere>
  );
}

function PullBusiness({ read }: { read: () => void }) {
  usePull(read);
  return null;
}
