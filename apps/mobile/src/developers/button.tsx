import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import type { PublicProfile } from '@tipme/contracts';
import {
  embedDefaultLabel,
  EMBED_LABEL_MAX,
  type EmbedColour,
  type EmbedStyle,
} from '@tipme/contracts/tip-link';
import { useRecipient } from '@/components/account/recipient-context';
import { nairaLabel } from '@/components/embed/embed-pieces';
import { usePaymentMode } from '@/components/payment-mode-context';
import { checkoutApiUrl } from '@/lib/api-client';
import { API_ORIGIN, avatarSource } from '@/lib/avatar-source';
import {
  builderErrors,
  builderTag,
  iframeSnippet,
  scriptSnippet,
  tipLink,
  typedNaira,
} from '@/lib/developers/embed-snippet';
import { profileTippingClosed } from '@/lib/payment-mode';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import type { SessionResult } from '@/lib/session-client';
import { amountOptions } from '@/lib/tip-amounts';
import { Words } from '~/settings/parts';
import { useRelease } from '~/shell/release';
import { Field } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Card, Chips, Empty, Panel } from '~/ui/parts';
import { buzz, Button, Press } from '~/ui/press';
import { BRAND, RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { PreviewBadge, PreviewButton, PreviewCard } from './button-preview';
import {
  Checks,
  Copyable,
  Failed,
  Legend,
  Soft,
  Told,
  useRead,
  Wait,
} from './parts';

export type How = 'script' | 'iframe' | 'link' | 'qr';
const HOWS: { id: How; label: string }[] = [
  { id: 'script', label: 'Script' },
  { id: 'iframe', label: 'Iframe' },
  { id: 'link', label: 'Link' },
  { id: 'qr', label: 'QR code' },
];
export const howOf = (asked: string | undefined): How =>
  HOWS.find(({ id }) => id === asked)?.id ?? 'script';
const STYLES: { id: EmbedStyle; label: string }[] = [
  { id: 'button', label: 'Button' },
  { id: 'badge', label: 'Badge' },
  { id: 'card', label: 'Card' },
];
const COLOURS: { id: EmbedColour; label: string }[] = [
  { id: 'purple', label: 'Purple' },
  { id: 'black', label: 'Black' },
  { id: 'white', label: 'White' },
];
const NOTES: Record<How, string> = {
  script: 'Paste it into your site’s HTML, where the button should go.',
  iframe: 'For sites that don’t allow scripts.',
  link: 'Works anywhere you can paste a link: a bio, an email, a menu.',
  qr: '',
};

/**
 * A tip button for any website. No keys, and no Test: it opens the real tip page, so it needs a page
 * people can open.
 */
export function TipButton({ start }: { start: How }) {
  const { profile } = useRecipient();
  if (profile.pageState !== 'live' || profile.suspended)
    return (
      <Empty
        title="Your page isn’t open yet"
        body="The button works when people can open your page."
        action={{ label: 'Go to Settings', href: '/dashboard/settings' }}
      />
    );
  return <Ready start={start} handle={profile.handle} />;
}

/** The page as a supporter reads it: whether it takes tips now. */
async function readPage(handle: string): Promise<SessionResult<PublicProfile>> {
  try {
    const response = await fetch(
      checkoutApiUrl(`/v1/profiles/${encodeURIComponent(handle)}`),
      { cache: 'no-store' },
    );
    if (!response.ok)
      return { ok: false, status: response.status, code: 'FAILED' };
    const { data } = (await response.json()) as { data: PublicProfile };
    return { ok: true, status: response.status, data };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
}

function Ready({ start, handle }: { start: How; handle: string }) {
  const payments = usePaymentMode();
  const { value, reload } = useRead(
    useCallback(() => readPage(handle), [handle]),
  );
  if (value.kind === 'loading') return <Wait words="Loading your tip button" />;
  if (value.kind === 'failed')
    return <Failed what="Your tip button" onRetry={reload} />;
  const closed =
    profileTippingClosed(payments, value.data) ||
    value.data.acceptingTips === false;
  return (
    <>
      {closed && (
        <Told
          title="Your page isn’t taking tips right now."
          acts={
            <Button
              small
              kind="black"
              label="Go to Settings"
              href="/dashboard/settings"
            />
          }
        >
          Buttons you’ve added say so, and work again when your page does.
        </Told>
      )}
      <Make start={start} />
    </>
  );
}

function Make({ start }: { start: How }) {
  const { profile } = useRecipient();
  const release = useRelease();
  const options = amountOptions(profile.tipAmounts);
  const presets = options.presets.map((preset) => preset.minor);
  const usual = embedDefaultLabel(profile.displayName);
  const [style, setStyle] = useState<EmbedStyle>('button');
  const [colour, setColour] = useState<EmbedColour>('purple');
  const [label, setLabel] = useState(usual);
  const [amounts, setAmounts] = useState<number[]>(presets);
  const [startAt, setStartAt] = useState('');
  const [place, setPlace] = useState('');
  const [night, setNight] = useState(false);
  const [how, setHow] = useState<How>(start);
  const origin = window.location.origin;

  const errors = builderErrors(
    { style, label, amountText: startAt, tag: place, amountsMinor: amounts },
    { minMinor: options.minMinor },
  );
  const chosen = presets.filter((minor) => amounts.includes(minor));
  const choices = {
    origin,
    handle: profile.handle,
    displayName: profile.displayName,
    style,
    colour,
    label,
    amountsMinor: chosen,
  };
  const amountNaira = errors.amount ? null : typedNaira(startAt);
  const tag = errors.tag ? null : builderTag(place);
  const linkWith = (tagged: string | null) =>
    tipLink({ origin, handle: profile.handle, amountNaira, tag: tagged });
  // A code counts as a QR scan, as My QR's does, unless the place has a name of its own.
  const qrLink = linkWith(tag ?? 'qr');
  const linked = how === 'link' || how === 'qr';
  // Copying waits only for the fields this one carries.
  const blocked = Boolean(
    linked ? errors.amount || errors.tag : errors.label || errors.amounts,
  );
  const text =
    how === 'script'
      ? scriptSnippet(choices)
      : how === 'iframe'
        ? iframeSnippet(choices)
        : linkWith(tag);
  const shown = chosen.length ? chosen : presets;
  return (
    <>
      <View
        style={[
          styles.view,
          {
            backgroundColor: night ? BRAND.black : BRAND.white,
            borderColor: night ? '#ffffff3d' : 'transparent',
          },
        ]}
      >
        <View style={styles.night}>
          <Press
            accessibilityLabel={
              night ? 'See it on a light page' : 'See it on a dark page'
            }
            onPress={() => {
              buzz.step();
              setNight(!night);
            }}
            style={[
              styles.round,
              { backgroundColor: night ? '#ffffff1f' : '#0000000f' },
            ]}
          >
            <Icon
              name={night ? 'sun' : 'moon'}
              color={night ? BRAND.white : BRAND.black}
              size={20}
            />
          </Press>
        </View>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Preview: ${
            style === 'card'
              ? `a card with ${shown.map(nairaLabel).join(', ')}`
              : style === 'badge'
                ? 'a badge, Tip on tipme'
                : `a button, ${label.trim() || usual}`
          }`}
          style={styles.sample}
        >
          {style === 'card' ? (
            <PreviewCard
              name={profile.displayName}
              handle={profile.handle}
              photo={
                profile.avatarPath
                  ? (avatarSource(
                      profile.avatarPath,
                      profile.displayName,
                      API_ORIGIN,
                    )?.src ?? null)
                  : null
              }
              amountsMinor={shown}
              startMinor={
                options.defaultMinor !== null &&
                chosen.includes(options.defaultMinor)
                  ? options.defaultMinor
                  : (shown[0] ?? options.minMinor)
              }
              night={night}
              fresh={release?.publicRedesign === true}
            />
          ) : style === 'badge' ? (
            <PreviewBadge colour={colour} />
          ) : (
            <PreviewButton label={label.trim() || usual} colour={colour} />
          )}
        </View>
      </View>
      <Card>
        <Chips
          label="How to add it"
          options={HOWS}
          value={how}
          onChange={setHow}
        />
        {how === 'qr' ? (
          <Code link={qrLink} amountNaira={amountNaira} />
        ) : (
          <>
            <Copyable
              key={how}
              on="card"
              wrap={how === 'link'}
              text={text}
              label={how === 'link' ? 'Copy the link' : 'Copy'}
              share="Share"
              disabled={blocked}
            />
            <Soft on="card" kind="small">
              {NOTES[how]}
            </Soft>
          </>
        )}
      </Card>
      <Panel>
        <Legend>Style</Legend>
        <Chips
          on="sheet"
          bleed={24}
          label="Style"
          options={STYLES}
          value={style}
          onChange={setStyle}
        />
        {style !== 'card' && (
          <>
            <Legend>Colour</Legend>
            <Chips
              on="sheet"
              bleed={24}
              label="Colour"
              options={COLOURS}
              value={colour}
              onChange={setColour}
            />
          </>
        )}
        {style === 'button' && (
          <Field
            label="Words on it"
            maxLength={EMBED_LABEL_MAX}
            autoComplete="off"
            problem={errors.label}
            value={label}
            onChangeText={setLabel}
          />
        )}
        {style === 'card' && (
          <Checks
            legend="Amounts on it"
            options={presets.map((minor) => ({
              id: String(minor),
              name: nairaLabel(minor),
            }))}
            coded={false}
            chosen={amounts.map(String)}
            problem={errors.amounts}
            onChange={(id, on) =>
              setAmounts(
                presets.filter((minor) =>
                  String(minor) === id ? on : amounts.includes(minor),
                ),
              )
            }
          />
        )}
        {linked && (
          <>
            <Field
              label="Start at, in naira, if you like"
              keyboardType="number-pad"
              autoComplete="off"
              hint="People can still change it."
              problem={errors.amount}
              value={startAt}
              onChangeText={setStartAt}
            />
            <Field
              label="Name for this place, if you like"
              maxLength={32}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              spellCheck={false}
              placeholder="website"
              hint="So you know where a tip came from. Letters, numbers and dashes."
              problem={errors.tag}
              value={place}
              onChangeText={setPlace}
            />
          </>
        )}
      </Panel>
    </>
  );
}

function Code({
  link,
  amountNaira,
}: {
  link: string;
  amountNaira: number | null;
}) {
  const t = useTheme();
  const { profile } = useRecipient();
  return (
    <View style={styles.qr}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`QR code for ${link}`}
        style={styles.code}
      >
        <SvgXml
          xml={paperCodeSvg(
            link,
            paperCode(profile.qrStyle, profile.qrCodeColour ?? null),
          )}
          width="100%"
          height="100%"
        />
      </View>
      <View style={styles.qrWords}>
        <Txt color={t.cardInk} selectable>
          {link}
        </Txt>
        <Soft on="card" kind="small">
          {amountNaira === null ? (
            'It opens your tip page.'
          ) : (
            <Words
              of={`It opens your tip page at ${nairaLabel(amountNaira * 100)}.`}
            />
          )}
        </Soft>
        <Button
          small
          kind="white"
          label="Style or print it in My QR"
          href="/dashboard/qr"
          style={styles.toQr}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  view: {
    minHeight: 200,
    justifyContent: 'center',
    paddingTop: 60,
    paddingBottom: 24,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  night: { position: 'absolute', top: 12, right: 12 },
  round: {
    alignItems: 'center',
    justifyContent: 'center',
    width: TAP,
    height: TAP,
    borderRadius: TAP / 2,
  },
  sample: { alignItems: 'center' },
  qr: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 18,
    marginTop: 14,
  },
  code: {
    width: 140,
    height: 140,
    padding: 10,
    borderRadius: 16,
    backgroundColor: BRAND.white,
  },
  qrWords: { flexGrow: 1, flexShrink: 1, flexBasis: 180, minWidth: 0 },
  toQr: { marginTop: 10 },
});
