import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { BusinessBalance, BusinessDetail } from '@tipme/contracts';
import {
  useBusinessWeek,
  useStaff,
  useWeekAcross,
} from '@/components/dashboard-poster/business/use-business-poster';
import { useInvitations } from '@/components/dashboard-redesign/business-reads';
import { useBusinessRevision } from '@/lib/business/use-business-live';
import { tipCountWord } from '@/lib/poster-tips';
import { hubLines, partsFor, type BusinessPart } from '@/lib/redesign-business';
import { apiFetch } from '@/lib/session-client';
import { followHref } from '~/native/links';
import { Logo } from '~/ui/avatar';
import { Money } from '~/ui/money';
import { Dot, Row, Tag } from '~/ui/parts';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { usePull, useSeenAgain } from './again';
import { FreeChoice } from './free';
import { BusinessNotices, OwnPageOffer } from './notices';
import type { PartProps } from './page';
import { ListPanel, partHref } from './parts';
import { Buy } from './plan';
import { Flow } from './sheets';
import { usePlan, type PlanModel } from './use-plan';

/** Whose business this is, and what TipMe has decided about it. */
export function HubTop({
  business,
  logo,
}: {
  business: BusinessDetail;
  logo: string | null;
}) {
  const t = useTheme();
  return (
    <View style={styles.top}>
      <Logo name={business.name} src={logo} size={48} onGround />
      <View style={styles.name}>
        <Txt kind="title" color={t.ink} accessibilityRole="header">
          {business.name}
        </Txt>
        {business.status !== 'verified' && (
          <Tag tone={business.status === 'pending' ? 'wait' : 'bad'}>
            {business.status === 'pending'
              ? 'Waiting for TipMe'
              : 'Paused by TipMe'}
          </Tag>
        )}
      </View>
    </View>
  );
}

/** The business itself: what stands in its way, then a line on how each part stands. */
export function Hub(props: PartProps) {
  // Business Pro may be switched off, and then nothing about it is asked for.
  return props.business.plan ? (
    <WithPlan {...props} />
  ) : (
    <Parts {...props} plan={null} />
  );
}
const WithPlan = (props: PartProps) => (
  <Parts {...props} plan={usePlan(props.business, props.page.refresh)} />
);

function Parts({
  business,
  page,
  plan,
}: PartProps & {
  /** Null while Business Pro is switched off. */
  plan: PlanModel | null;
}) {
  const t = useTheme();
  const router = useRouter();
  const owner = business.you.role === 'owner';
  const [sheet, setSheet] = useState<'buy' | 'free' | null>(null);
  const staff = useStaff(business);
  const across = useWeekAcross(business);
  const totals = useBusinessWeek(business, across.attempt);
  const invitations = useInvitations(business.id);
  const [again, setAgain] = useState(0);
  const balance = useBalanceLine(business.id, owner, again);
  const team = () => {
    staff.reload();
    invitations.reload();
    setAgain((n) => n + 1);
  };
  usePull(() => {
    team();
    across.retry();
  });
  useSeenAgain(team);

  const { freeLimits: free } = business;
  const { members } = staff;
  const { week } = across;
  const suggested = staff.shares?.find(
    (row) => row.state === 'pending' && row.proposedBy === 'member',
  );
  const lines: Record<BusinessPart, ReactNode> = hubLines({
    status: business.status,
    free,
    members,
    waiting: invitations.rows?.length ?? null,
    tips: week.state === 'ready' && week.fewer === 0 ? week.total : null,
    places: business.locations
      .filter((place) => !place.closed)
      .map((place) => place.name),
    suggested: suggested?.shownName ?? null,
    plan: business.plan,
  });
  if (
    business.status === 'verified' &&
    week.state === 'ready' &&
    totals &&
    'totalMinor' in totals.total
  )
    lines.week = (
      <>
        <Money minor={totals.total.totalMinor} />, {week.total}{' '}
        {tipCountWord(week.total)}
      </>
    );
  const needsBank =
    balance?.payoutAccount === 'needed' ||
    balance?.payoutAccount === 'setting_up';
  if (balance)
    lines.money = needsBank ? (
      'Add your bank account'
    ) : (
      <>
        <Money minor={balance.balanceMinor} /> in the balance
      </>
    );
  const attention: Partial<Record<BusinessPart, boolean>> = {
    share: Boolean(suggested),
    money: needsBank,
    plan: plan?.state === 'grace' || plan?.state === 'ended',
  };
  const close = () => setSheet(null);
  return (
    <>
      <BusinessNotices
        business={business}
        staff={members?.length ?? null}
        sharesOn={page.sharesOn}
        signup={page.signup}
        plan={plan}
        onBuy={() => setSheet('buy')}
        onChoose={() => setSheet('free')}
      />
      <ListPanel>
        {partsFor({ owner, plans: plan !== null }).map(({ id, title }, i) => (
          <Row
            key={id}
            on="sheet"
            first={i === 0}
            title={title}
            small={lines[id]}
            after={
              attention[id] && (
                <Dot label="Needs your attention" color={t.sheetLink} />
              )
            }
            href={partHref(business.id, id)}
          />
        ))}
      </ListPanel>
      {page.accountOnly && <OwnPageOffer />}
      <Flow
        onClose={() => {
          plan?.clearProblem();
          close();
        }}
        step={
          sheet === 'buy' && plan ? (
            <Buy
              key="buy"
              business={business}
              model={plan}
              onBack={() => {
                close();
                followHref(router, partHref(business.id, 'plan'));
              }}
            />
          ) : sheet === 'free' && free && members ? (
            <FreeChoice
              key="free"
              business={business}
              free={free}
              members={members}
              onSaved={(next) => {
                close();
                page.onChange(next);
                say('Saved');
              }}
            />
          ) : null
        }
      />
    </>
  );
}

/**
 * An owner's balance for the list's one line (useBalance() on the website, which reads it once a visit; a
 * phone also comes back to this list from Money). Only TipMe's own record, and the API answers an owner
 * alone, so nobody else asks.
 */
function useBalanceLine(businessId: string, owner: boolean, again: number) {
  const [balance, setBalance] = useState<BusinessBalance | null>(null);
  const revision = useBusinessRevision();
  useEffect(() => {
    if (!owner) return;
    let live = true;
    void apiFetch<BusinessBalance>(
      `/v1/me/businesses/${businessId}/balance`,
    ).then((result) => {
      if (live && result.ok) setBalance(result.data);
    });
    return () => {
      live = false;
    };
  }, [businessId, owner, revision, again]);
  return balance;
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 6 },
  name: { flex: 1, minWidth: 0, gap: 5 },
});
