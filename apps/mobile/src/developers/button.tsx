import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { EMBED_LABEL_MAX } from '@tipme/contracts/tip-link';
import { useRecipient } from '@/components/account/recipient-context';
import { nairaLabel } from '@/components/embed/embed-pieces';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { Words } from '~/settings/parts';
import { Field } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Card, Chips, Empty, Panel } from '~/ui/parts';
import { buzz, Button, Press } from '~/ui/press';
import { BRAND, RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { PreviewBadge, PreviewButton, PreviewCard } from './button-preview';
import { Checks, Copyable, Failed, Legend, Soft, Told, Wait } from './parts';
import {
  COLOURS,
  STYLES,
  useOpenPage,
  useTipButton,
  type How,
} from './use-tip-button';

const HOWS: { id: How; label: string }[] = [
  { id: 'script', label: 'Script' },
  { id: 'iframe', label: 'Iframe' },
  { id: 'link', label: 'Link' },
  { id: 'qr', label: 'QR code' },
];
export const howOf = (asked: string | undefined): How =>
  HOWS.find(({ id }) => id === asked)?.id ?? 'script';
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

function Ready({ start, handle }: { start: How; handle: string }) {
  const { kind, closed, reload } = useOpenPage(handle);
  if (kind === 'loading') return <Wait words="Loading your tip button" />;
  if (kind === 'failed')
    return <Failed what="Your tip button" onRetry={reload} />;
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
  const of = useTipButton(start);
  const { how, style, colour, errors, linked, text } = of;
  const [night, setNight] = useState(false);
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
          accessibilityLabel={of.said}
          style={styles.sample}
        >
          {style === 'card' ? (
            <PreviewCard {...of.card} night={night} />
          ) : style === 'badge' ? (
            <PreviewBadge colour={colour} />
          ) : (
            <PreviewButton label={of.words} colour={colour} />
          )}
        </View>
      </View>
      <Card>
        <Chips
          label="How to add it"
          options={HOWS}
          value={how}
          onChange={of.setHow}
        />
        {how === 'qr' ? (
          <Code link={of.qrLink} amountNaira={of.amountNaira} />
        ) : (
          <>
            <Copyable
              key={how}
              on="card"
              wrap={how === 'link'}
              text={text}
              label={how === 'link' ? 'Copy the link' : 'Copy'}
              share="Share"
              disabled={of.blocked}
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
          onChange={of.setStyle}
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
              onChange={of.setColour}
            />
          </>
        )}
        {style === 'button' && (
          <Field
            label="Words on it"
            maxLength={EMBED_LABEL_MAX}
            autoComplete="off"
            problem={errors.label}
            value={of.label}
            onChangeText={of.setLabel}
          />
        )}
        {style === 'card' && (
          <Checks
            legend="Amounts on it"
            options={of.presets.map((minor) => ({
              id: String(minor),
              name: nairaLabel(minor),
            }))}
            coded={false}
            chosen={of.amounts.map(String)}
            problem={errors.amounts}
            onChange={(id, on) => of.setAmount(Number(id), on)}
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
              value={of.startAt}
              onChangeText={of.setStartAt}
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
              value={of.place}
              onChangeText={of.setPlace}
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
