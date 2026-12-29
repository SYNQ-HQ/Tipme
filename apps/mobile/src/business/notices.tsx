import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { BusinessDetail } from '@tipme/contracts';
import { useOwnPageOffer } from '@/components/business/own-page-card';
import { longDateOf } from '@/lib/lagos-time';
import { freeNotice } from '@/lib/redesign-business';
import { apiFetch } from '@/lib/session-client';
import { Quiet } from '~/withdraw/parts';
import { Panel, Steps } from '~/ui/parts';
import { Button } from '~/ui/press';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Acts, Lead, partHref, printHref } from './parts';
import type { PlanModel } from './use-plan';

/** What stands in the business's way, or what just changed: said once, above every part. */
export function BusinessNotices({
  business,
  staff,
  sharesOn,
  signup,
  plan,
  onChoose,
}: {
  business: BusinessDetail;
  /** People on the team; null until read. */
  staff: number | null;
  sharesOn: boolean;
  signup: boolean;
  plan: PlanModel | null;
  onChoose: () => void;
}) {
  const owner = business.you.role === 'owner';
  // Seen once: it stays for this visit, though the business read again no longer says so.
  const [celebrate] = useState(signup && business.you.celebrate === true);
  useEffect(() => {
    if (celebrate)
      void apiFetch(`/v1/me/businesses/${business.id}/verified-seen`, {
        method: 'POST',
        body: {},
      });
  }, [celebrate, business.id]);

  if (business.status === 'pending')
    return (
      <Panel title="What happens next">
        <Steps
          steps={[
            {
              label: 'Sent to TipMe',
              small: longDateOf(business.appliedAt),
              state: 'done',
            },
            {
              label: 'TipMe checks your details',
              small: 'We may email you a question.',
              state: 'next',
            },
            { label: 'Your codes go live', small: '', state: 'next' },
          ]}
        />
        <Quiet>
          {owner && sharesOn
            ? 'You can add your logo, bank and staff now.'
            : 'You can add your logo and staff now.'}
        </Quiet>
        <Acts>
          <Button
            label="Invite staff"
            kind="purple"
            small
            href={partHref(business.id, 'team')}
          />
          {owner && sharesOn && (
            <Button
              label="Add your bank"
              kind="quiet"
              small
              href={partHref(business.id, 'money')}
            />
          )}
        </Acts>
      </Panel>
    );
  if (business.status === 'suspended')
    return (
      <Told
        title="TipMe paused this business."
        acts={<Button label="Contact TipMe" small href="/dashboard/help" />}
      >
        {`${business.suspendedReason ? `${business.suspendedReason} ` : ''}${
          owner && sharesOn
            ? 'Your pages don’t take tips, and withdrawals and bank changes wait for now.'
            : 'Your pages don’t take tips for now.'
        }`}
      </Told>
    );

  const told = freeNotice({
    free: business.freeLimits,
    staff,
    lapsedAt: business.proLapsedAt ?? null,
    graceEndsAt: plan?.graceEndsAt ?? null,
  });
  return (
    <>
      {celebrate && (
        <Told
          title={`${business.name} is live`}
          acts={
            <>
              <Button label="Print codes" small href={printHref(business.id)} />
              <Button
                label="Invite staff"
                kind="quiet"
                small
                href={partHref(business.id, 'team')}
              />
            </>
          }
        >
          Print your code and invite your staff.
        </Told>
      )}
      {told && (
        <Told
          title={told.title}
          acts={
            owner && (
              <>
                <Button
                  label="See your plan"
                  small
                  href={partHref(business.id, 'plan')}
                />
                {business.freeLimits?.overLimit && (
                  <Button
                    label={
                      told.kind === 'grace'
                        ? 'Choose who stays on'
                        : 'Choose who takes tips'
                    }
                    kind="quiet"
                    small
                    onPress={onChoose}
                  />
                )}
              </>
            )
          }
        >
          {plan?.graceEndsAt && told.kind === 'grace'
            ? // Not the website's "Pay by": the app takes no payment for it.
              told.body.replace(
                /^Pay by .*? to keep it\./,
                `You keep it until ${longDateOf(plan.graceEndsAt)}.`,
              )
            : told.body}
        </Told>
      )}
    </>
  );
}

/** A white notice with room for more than one button, which the kit's Notice hasn't. */
function Told({
  title,
  acts,
  children,
}: {
  title: string;
  acts?: ReactNode;
  children: string;
}) {
  const t = useTheme();
  return (
    <Panel style={styles.told}>
      <View accessible accessibilityLiveRegion="polite">
        <Txt kind="strong" color={t.sheetInk}>
          {title}
        </Txt>
        <Txt kind="small" color={t.sheetInk} style={{ marginTop: 2 }}>
          {children}
        </Txt>
      </View>
      {acts && <Acts>{acts}</Acts>}
    </Panel>
  );
}

/** A login with only a business is offered a page of its own; "Not now" hides it for 90 days. */
export function OwnPageOffer() {
  const { hidden, notNow } = useOwnPageOffer();
  if (hidden) return null;
  return (
    <Lead
      title="Want tips yourself?"
      body="Turn on your own page with this same sign-in."
    >
      <Button
        label="Turn on your page"
        kind="white"
        small
        href="/dashboard/settings/own-page"
      />
      <Button label="Not now" kind="card" small onPress={notNow} />
    </Lead>
  );
}

const styles = StyleSheet.create({
  told: {
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: RADIUS.notice,
  },
});
