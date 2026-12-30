import { useState, type ReactNode } from 'react';
import type { HomeLine, HomeNotice } from '@/lib/redesign-home';
import { whenAt } from '@/lib/redesign-withdraw';
import { Money } from '~/ui/money';
import { Notice } from '~/ui/parts';
import { TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const MOVING = {
  way: 'is on its way to your bank',
  leaving: 'is leaving TipMe',
  review: 'is being checked',
} as const;

/** The one line under the balance. It keeps its height while there is nothing true to say yet. */
export function HomeSub({
  line,
  onCheck,
  onMoney,
}: {
  line: HomeLine | null;
  onCheck: () => Promise<void>;
  /** Opens Withdraw over Home: on the amount (null), or on one withdrawal. */
  onMoney: (follow: string | null) => void;
}) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  if (line && 'id' in line)
    return (
      <TextButton
        label={
          <>
            <Money minor={line.minor} /> {MOVING[line.kind]}
          </>
        }
        accessibilityLabel={`A withdrawal ${MOVING[line.kind]}`}
        onPress={() => onMoney(line.id)}
      />
    );
  if (line?.kind === 'check-again')
    return (
      <TextButton
        label="Something changed. Check again"
        onPress={() => {
          if (busy) return;
          setBusy(true);
          void onCheck().finally(() => setBusy(false));
        }}
      />
    );
  return (
    <Txt
      kind="strong"
      weight={600}
      color={t.ink}
      testID="home-line"
      style={{ minHeight: 24 }}
    >
      {line && said(line)}
    </Txt>
  );
}

export function said(
  line: Exclude<
    HomeLine,
    { kind: 'check-again' | 'way' | 'leaving' | 'review' }
  >,
): ReactNode {
  switch (line.kind) {
    case 'tip-checking':
      return (
        <>
          <Money minor={line.minor} /> is being checked
        </>
      );
    case 'bank-checking':
      return 'We’re checking your bank details. This usually takes a few minutes.';
    case 'kept':
      return 'Kept for you until you add your bank account.';
    case 'part':
      return (
        <>
          <Money minor={line.minor} /> ready to withdraw
          {line.restAt && `. The rest is ready by ${whenAt(line.restAt)}.`}
        </>
      );
    case 'none-ready':
      return line.at
        ? `Ready to withdraw by ${whenAt(line.at)}`
        : 'Nothing ready to withdraw yet';
    case 'empty':
      return line.withdrawn
        ? 'All withdrawn. Your next tip will be ready here.'
        : 'Your balance is empty. Your next tip will show here.';
    case 'ready':
      return line.todayMinor ? (
        <>
          Ready to withdraw. <Money minor={line.todayMinor} /> came in today
        </>
      ) : (
        'Ready to withdraw'
      );
  }
}

/** A notice's words, for the box above and for its row under "For your account". */
export function noticeWords(notice: HomeNotice): {
  title: ReactNode;
  body: ReactNode;
} {
  if (notice.id === 'dispute' && notice.minor)
    return {
      title: notice.title,
      body: (
        <>
          We’ve held <Money minor={notice.minor} /> until it’s settled.
        </>
      ),
    };
  return {
    title: notice.minor ? (
      <>
        <Money minor={notice.minor} /> {notice.title}
      </>
    ) : (
      notice.title
    ),
    body: notice.body,
  };
}

/** The one notice on Home, the most serious first. */
export function HomeNoticeBox({
  notice,
  onMoney,
}: {
  notice: HomeNotice;
  onMoney: (follow: string | null) => void;
}) {
  const { action, money } = notice;
  return (
    <Notice
      {...noticeWords(notice)}
      {...(action
        ? {
            action: money
              ? {
                  label: action.label,
                  onPress: () => onMoney(money.follow ?? null),
                }
              : { label: action.label, href: action.href },
          }
        : {})}
    />
  );
}
