import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  DashboardSummary,
  EarningsSummary,
  MomentView,
  MyProfile,
} from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { useWhatsNew } from '@/components/dashboard/whats-new-context';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { useBusinessOffer } from '@/components/dashboard-poster/lower/use-business-offer';
import { usePaymentMode } from '@/components/payment-mode-context';
import { formatNaira } from '@/lib/demo-amount';
import { tipsCoveredLine } from '@/lib/fee-waiver-recipient';
import { resolveContext } from '@/lib/landing/context';
import type { AttentionItem } from '@/lib/owner-attention';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { keepLine } from '@/lib/poster-home';
import { dayBars, momentCopy } from '@/lib/poster-home-lower';
import { struckOldPrice } from '@/lib/poster-settings';
import { SPECIAL_LINES, type HomeNotice } from '@/lib/redesign-home';
import { apiFetch } from '@/lib/session-client';
import { usePlanFees } from '@/lib/use-plan-fees';
import { hasNewUpdates } from '@/lib/whats-new';
import { Avatar } from '~/ui/avatar';
import { Money } from '~/ui/money';
import { Card, Dot, Row, SwitchRow } from '~/ui/parts';
import { Button, Press } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { MONEY_FONT, Txt } from '~/ui/type';
import { noticeWords } from './home-words';
import { LookBackRows } from './look-back-rows';

/** What was kept this week, against the last, and each of the last seven days. */
export function WeekCard({
  summary,
  now,
}: {
  summary: DashboardSummary;
  now: Date;
}) {
  const t = useTheme();
  const hidden = useAmountsHidden();
  const earnings = usePanel<EarningsSummary>('/v1/me/earnings', {
    live: ['tips.changed'],
  });
  const count = earnings.data?.allTime.tips ?? null;
  const bars = dayBars(summary.last7Days, now);
  const facts: [string, React.ReactNode][] = [
    ['Today', <Money key="t" minor={summary.today} weight={700} />],
    ['Yesterday', <Money key="y" minor={summary.yesterday} weight={700} />],
    ...(count === null
      ? []
      : ([
          [
            'All time',
            `${count.toLocaleString('en-NG')} ${count === 1 ? 'tip' : 'tips'}`,
          ],
        ] as [string, string][])),
  ];
  return (
    <Card
      title="This week"
      link={{ label: 'Earnings', href: '/dashboard/earnings' }}
    >
      <Txt kind="figure" color={t.cardInk}>
        <Money minor={summary.thisWeek} />
      </Txt>
      <Txt kind="small" color={t.cardQuiet}>
        You kept this since Monday. Last week was{' '}
        <Money minor={summary.lastWeek} />
      </Txt>
      <Txt kind="small" color={t.cardQuiet} style={{ marginTop: 14 }}>
        Last 7 days
      </Txt>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`What you kept on each of the last 7 days${
          hidden
            ? ', amounts hidden'
            : `: ${bars.map((bar) => `${bar.label} ${formatNaira(bar.minor)}`).join(', ')}`
        }`}
        style={styles.bars}
      >
        {bars.map((bar) => (
          <View key={bar.label} style={styles.bar}>
            <View style={styles.pole}>
              <View
                style={{
                  height: `${hidden ? 0 : Math.round(bar.scale * 100)}%`,
                  minHeight: 3,
                  borderRadius: 7,
                  backgroundColor:
                    bar.label === 'Today' ? BRAND.pale : BRAND.purple,
                }}
              />
            </View>
            <Txt
              kind="label"
              color={bar.label === 'Today' ? t.cardInk : t.cardQuiet}
              center
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
              style={{ fontSize: 12 }}
            >
              {bar.label}
            </Txt>
          </View>
        ))}
      </View>
      <View style={styles.facts}>
        {facts.map(([label, value]) => (
          <Txt key={label} kind="small" color={t.cardQuiet}>
            {label}{' '}
            <Txt kind="small" weight={700} color={t.cardInk}>
              {value}
            </Txt>
          </Txt>
        ))}
      </View>
    </Card>
  );
}

/** Whose page this is, and whether supporters can see it. */
export function LiveCard({ profile }: { profile: MyProfile }) {
  const t = useTheme();
  const live = profile.pageState === 'live';
  return (
    <Card label="Your page" style={styles.live}>
      <Avatar
        who={{
          name: profile.displayName,
          avatarPath: profile.avatarPath ?? null,
        }}
        size={46}
      />
      <View style={{ flex: 1, minWidth: 120 }}>
        <Txt weight={700} color={t.cardInk} style={{ lineHeight: 21 }}>
          {profile.suspended
            ? 'Your page is paused'
            : live
              ? 'Your page is live'
              : 'Your page is offline'}
        </Txt>
        <Txt kind="tiny" color={t.cardQuiet}>
          {profile.displayName}, @{profile.handle}
        </Txt>
      </View>
      {!profile.suspended && (
        <Button
          kind="card"
          small
          label={live ? 'See my page' : 'Finish setting up'}
          href={live ? `/@${profile.handle}` : '/dashboard/welcome'}
        />
      )}
    </Card>
  );
}

/** The newest moment and its switch, and the week and month to look back on. */
export function SharingCard({ pro, now }: { pro: boolean; now: Date }) {
  const t = useTheme();
  const panel = usePanel<MomentView[]>('/v1/me/moments', {
    live: ['moments.changed'],
  });
  const [busy, setBusy] = useState(false);
  const moment = momentCopy(panel.data, now.getTime(), false);
  const toggle = async (on: boolean) => {
    if (!moment.id || busy) return;
    setBusy(true);
    const result = await apiFetch(`/v1/me/moments/${moment.id}/share`, {
      method: on ? 'POST' : 'DELETE',
      ...(on ? { body: {} } : {}),
    });
    if (result.ok) {
      say(on ? 'Shared on your page' : 'Removed from your page');
      await panel.reload();
    } else say('That didn’t work. Try again.');
    setBusy(false);
  };
  return (
    <Card title="Worth sharing">
      {moment.title && (
        <Txt kind="lead" color={t.cardInk}>
          {moment.title}
        </Txt>
      )}
      {moment.id && (
        <SwitchRow
          label="Show this on my page"
          small="For 14 days. It never shows what you were given."
          value={moment.shared}
          busy={busy}
          onChange={(on) => void toggle(on)}
        />
      )}
      <LookBackRows pro={pro} />
    </Card>
  );
}

/** What waits behind the first notice, the recovery email, what's new, and adding a business. */
export function AccountCard({
  notices,
  attention,
}: {
  notices: readonly HomeNotice[];
  attention: readonly AttentionItem[] | null;
}) {
  const t = useTheme();
  const { status } = useWhatsNew();
  const business = useBusinessOffer();
  const recovery = attention?.find((item) => item.id === 'add_recovery_email');
  const was = struckOldPrice(business.priceMinor, business.oldMinor);
  return (
    <Card title="For your account">
      {notices.map((notice) => {
        const words = noticeWords(notice);
        return (
          <Row
            key={notice.id}
            title={words.title}
            small={words.body}
            lines={4}
            href={notice.action?.href}
          />
        );
      })}
      {recovery && (
        <Row
          title={recovery.title}
          small="So you can get back in if you lose access to your email"
          href={recovery.action?.href}
        />
      )}
      <Row
        title="What’s new in TipMe"
        small="See the latest changes"
        href="/dashboard/whats-new"
        after={
          hasNewUpdates(status) && <Dot label="new updates" color={t.link} />
        }
      />
      {business.show && (
        <Row
          title="Do you run a business?"
          lines={4}
          small={
            <>
              One QR for each place. Tips reach your staff. Free to start.
              {business.priceMinor !== null && (
                <>
                  {' '}
                  Business Pro is{' '}
                  {was !== null && (
                    <>
                      <Txt
                        kind="tiny"
                        color={t.cardQuiet}
                        style={{
                          textDecorationLine: 'line-through',
                          fontFamily: MONEY_FONT[500],
                        }}
                      >
                        {formatNaira(was)}
                      </Txt>{' '}
                    </>
                  )}
                  <Txt
                    kind="tiny"
                    color={t.cardQuiet}
                    style={{ fontFamily: MONEY_FONT[500] }}
                  >
                    {formatNaira(business.priceMinor)}
                  </Txt>{' '}
                  a month.
                </>
              )}
            </>
          }
          href="/dashboard/business/apply"
        />
      )}
    </Card>
  );
}

/** The last line: a special date, what the person keeps of a tip, and the small links. */
export function HomeFoot({
  summary,
  plan,
}: {
  summary: DashboardSummary;
  plan: MyProfile['plan'];
}) {
  const t = useTheme();
  const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();
  const special =
    resolveContext({ now: new Date(), search: '', timeZone, language: locale })
      .special ?? null;
  const fees = usePlanFees();
  const { footerNote } = paymentModeCopy(usePaymentMode());
  const keep =
    tipsCoveredLine(summary.tipFeeWaiver) ??
    keepLine(
      plan ?? 'free',
      fees.state === 'read'
        ? {
            freeBps: Math.round(fees.fees.freePercent * 100),
            proBps: Math.round(fees.fees.proPercent * 100),
          }
        : null,
    )?.replace(/^TipMe Pro · /, '');
  const lines = [
    special && SPECIAL_LINES[special],
    keep && `${keep.replace(/\.$/, '')}.`,
    footerNote,
  ].filter(Boolean);
  return (
    <View style={styles.foot}>
      {lines.map((line) => (
        <Txt key={line} kind="small" weight={600} color={t.ink}>
          {line}
        </Txt>
      ))}
      <View style={styles.links}>
        {(
          [
            ['Help', '/dashboard/help'],
            ['Privacy', '/legal/privacy'],
            ['Terms', '/legal/terms'],
          ] as const
        ).map(([label, href]) => (
          <Press
            key={href}
            href={href}
            accessibilityLabel={label}
            style={styles.link}
          >
            <Txt kind="small" weight={600} color={t.ink}>
              {label}
            </Txt>
          </Press>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', gap: 8, height: 142, marginTop: 12 },
  bar: { flex: 1, gap: 7 },
  pole: { flex: 1, justifyContent: 'flex-end' },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 18,
    rowGap: 2,
    marginTop: 14,
  },
  live: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  foot: { paddingHorizontal: 4, paddingTop: 14, gap: 2 },
  links: { flexDirection: 'row', gap: 20 },
  link: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
});
