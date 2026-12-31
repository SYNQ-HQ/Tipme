import { printAsync } from 'expo-print';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { GiftReceipt, GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useGivingGiftReceipt } from '@/app/dashboard/giving/gifts/[giftId]/receipt/use-giving-gift-receipt';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { API_ORIGIN } from '@/lib/avatar-source';
import { formatNaira } from '@/lib/demo-amount';
import { givingImageSource } from '@/lib/giving/image-source';
import { dateTimeOf } from '@/lib/lagos-time';
import { receiptMark, receiptStamped } from '@/lib/poster-giving-receipt';
import { readPicture } from '~/swaps/lib/business/logo';
import { Logo } from '~/ui/avatar';
import { Bones, LoadFailed, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND } from '~/ui/theme';
import { say } from '~/ui/toast';
import { moneyFace, Txt } from '~/ui/type';
import { Lost } from './page';
import { Acts, Soft } from './parts';

const COPY = GIVING_COPY.receipt;
/** Paper is the same cream, with ink, in every look. */
const PAPER = { paper: '#fbfaf6', ink: '#0b0b0b', quiet: '#45423d' };

/** A gift's receipt, to print or keep: the server's own, with no way to reach whoever gave. */
export function GiftReceiptPage({
  organisation,
  giftId,
}: {
  organisation: GivingOrganisationDetail;
  giftId: string;
}) {
  const { receipt, error, failedStatus, reload } = useGivingGiftReceipt(
    organisation,
    giftId,
  );
  const hidden = useAmountsHidden();
  const [shown, setShown] = useState(false);
  if (error && !receipt && (failedStatus === 404 || failedStatus === 400))
    return <Lost />;
  return (
    <Screen title="Receipt" testID="gift-receipt">
      {!receipt ? (
        error ? (
          <LoadFailed onRetry={reload} />
        ) : (
          <Panel>
            <Bones heights={[54, 220]} label="Loading the receipt" on="sheet" />
          </Panel>
        )
      ) : hidden && !shown ? (
        <Panel title="A receipt shows its amount">
          <Soft>Your amounts are hidden on this device.</Soft>
          <Acts>
            <Button
              label="Show the receipt"
              kind="purple"
              onPress={() => setShown(true)}
            />
          </Acts>
        </Panel>
      ) : (
        <>
          <Paper receipt={receipt} />
          <Button
            label="Print or save"
            icon="print"
            kind="white"
            full
            onPress={() => void print(receipt)}
          />
        </>
      )}
    </Screen>
  );
}

/** What a receipt says about its gift. Only a gift the server calls paid is called confirmed. */
function told({ status, organisation: { name } }: GiftReceipt): {
  title: string;
  lines: string[];
} {
  switch (status) {
    case 'pending':
      return {
        title: COPY.pendingTitle,
        lines: [COPY.pendingLine, COPY.pendingNote],
      };
    case 'successful':
      return { title: COPY.successTitle(name), lines: [COPY.successLine] };
    case 'failed':
      return {
        title: COPY.failedTitle,
        lines: [COPY.failedLine(name), COPY.failedNote],
      };
    case 'refunded':
      return { title: COPY.refundedTitle, lines: [COPY.refundedLine(name)] };
  }
}
const pairsOf = (receipt: GiftReceipt): [string, string][] => [
  [COPY.organisationLabel, receipt.organisation.name],
  ...(receipt.branch
    ? [[COPY.branchLabel, receipt.branch] as [string, string]]
    : []),
  [COPY.categoryLabel, receipt.category],
  [COPY.amountLabel, formatNaira(receipt.amountMinor)],
  [COPY.dateLabel, dateTimeOf(receipt.createdAt)],
  [COPY.referenceLabel, receipt.reference],
  [COPY.statusLabel, COPY.status[receipt.status]],
];

export function Paper({ receipt }: { receipt: GiftReceipt }) {
  const { organisation, status } = receipt;
  const { title, lines } = told(receipt);
  const mark = receiptMark(status);
  const { ink, quiet } = PAPER;
  return (
    <View style={styles.paper}>
      <View style={styles.who}>
        <Logo
          name={organisation.name}
          src={givingImageSource(organisation.logoPath, API_ORIGIN)}
          size={44}
        />
        <Txt weight={700} color={ink} style={styles.grow}>
          {organisation.name}
        </Txt>
      </View>
      <View style={styles.told}>
        {/* Drawn only: the words under it say the same. */}
        {mark && (
          <View accessibilityElementsHidden importantForAccessibility="no">
            <Txt
              kind="tiny"
              weight={700}
              color={mark === 'tick' ? BRAND.white : ink}
              style={mark === 'tick' ? styles.tick : styles.checking}
            >
              {mark === 'tick' ? '✓' : 'Checking'}
            </Txt>
          </View>
        )}
        <Txt kind="lead" color={ink} accessibilityRole="header">
          {title}
        </Txt>
        {lines.map((line) => (
          <Txt key={line} kind="small" color={quiet}>
            {line}
          </Txt>
        ))}
      </View>
      <View style={styles.amount}>
        <Txt
          testID="gift-receipt-amount"
          color={ink}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={styles.big}
        >
          {formatNaira(receipt.amountMinor)}
        </Txt>
        {receiptStamped(status) && (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.stamp}
          >
            <Txt kind="tiny" weight={800} color={BRAND.purple}>
              CONFIRMED
            </Txt>
          </View>
        )}
      </View>
      <View>
        <Txt kind="card" color={ink} accessibilityRole="header">
          {COPY.detailsTitle}
        </Txt>
        {pairsOf(receipt).map(([label, value]) => (
          <View key={label} style={styles.pair} accessible>
            <Txt kind="small" color={quiet}>
              {label}
            </Txt>
            <Txt kind="small" weight={700} color={ink} style={styles.value}>
              {label === COPY.amountLabel ? (
                <Text style={moneyFace(700)}>{value}</Text>
              ) : (
                value
              )}
            </Txt>
          </View>
        ))}
      </View>
      {status === 'successful' && (
        <Txt kind="small" color={quiet} center>
          {receipt.paidVia}
        </Txt>
      )}
    </View>
  );
}

const safe = (words: string) =>
  words.replace(/[&<>"']/g, (one) => `&#${one.charCodeAt(0)};`);
/** The same receipt as one page. */
export function receiptHtml(
  receipt: GiftReceipt,
  /** The organisation's logo as data: paper can't wait for an address, nor send who is asking. */
  logo: string | null,
): string {
  const { title, lines } = told(receipt);
  const { ink, quiet } = PAPER;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>@page{margin:18mm}body{margin:0;color:${ink};font:15px/1.5 -apple-system,Roboto,Arial,sans-serif}h1{margin:18px 0 4px;font-size:26px;line-height:1.2}h2{margin:26px 0 6px;font-size:17px}p{margin:2px 0;color:${quiet}}.org{color:${ink};font-weight:700}.org img{width:44px;height:44px;margin-right:12px;border-radius:12px;object-fit:cover;vertical-align:middle}.big{margin:22px 0 0;color:${ink};font-size:52px;font-weight:700;line-height:1.1}table{width:100%;border-collapse:collapse}td{padding:9px 0;border-top:1px solid #ddd}td:last-child{text-align:right;font-weight:700}</style></head><body><p class="org">${logo ? `<img src="${safe(logo)}" alt="">` : ''}${safe(receipt.organisation.name)}</p><h1>${safe(title)}</h1>${lines.map((line) => `<p>${safe(line)}</p>`).join('')}<p class="big">${safe(formatNaira(receipt.amountMinor))}</p><h2>${safe(COPY.detailsTitle)}</h2><table>${pairsOf(
    receipt,
  )
    .map(
      ([label, value]) =>
        `<tr><td>${safe(label)}</td><td>${safe(value)}</td></tr>`,
    )
    .join(
      '',
    )}</table>${receipt.status === 'successful' ? `<p style="margin-top:20px">${safe(receipt.paidVia)}</p>` : ''}</body></html>`;
}
export async function print(receipt: GiftReceipt) {
  try {
    const at = givingImageSource(receipt.organisation.logoPath, API_ORIGIN);
    const logo = at ? await readPicture(at) : null;
    await printAsync({ html: receiptHtml(receipt, logo) });
  } catch (error) {
    if (!closedPrinting(error)) say('We couldn’t print it. Please try again.');
  }
}
/** Closing the print sheet comes back as an error too, and needs no words. */
export const closedPrinting = (error: unknown) =>
  /did not complete/i.test(String(error));

const styles = StyleSheet.create({
  grow: { flex: 1 },
  paper: {
    gap: 18,
    paddingVertical: 28,
    paddingHorizontal: 22,
    borderRadius: 4,
    backgroundColor: PAPER.paper,
  },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  told: { gap: 4, alignItems: 'flex-start' },
  tick: {
    width: 32,
    height: 32,
    overflow: 'hidden',
    marginBottom: 6,
    borderRadius: 16,
    backgroundColor: BRAND.purple,
    fontSize: 17,
    lineHeight: 32,
    textAlign: 'center',
  },
  checking: {
    overflow: 'hidden',
    marginBottom: 6,
    paddingVertical: 3,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#ffd98a',
  },
  amount: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  big: {
    flexShrink: 1,
    marginRight: 12,
    ...moneyFace(800),
    fontSize: 48,
    lineHeight: 56,
    letterSpacing: -1.5,
  },
  stamp: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderWidth: 2,
    borderColor: BRAND.purple,
    borderRadius: 6,
    transform: [{ rotate: '-8deg' }],
  },
  pair: {
    flexDirection: 'row',
    gap: 16,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: 'rgba(11,11,11,0.12)',
  },
  value: { flex: 1, textAlign: 'right' },
});
