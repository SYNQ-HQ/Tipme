import { useRef, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { EMBED_LABEL_MAX } from '@tipme/contracts/tip-link';
import { useRecipient } from '@/components/account/recipient-context';
import { PAGE_LINK, qrFileName } from '@/lib/poster-qr';
import { nairaLabel } from '@/components/embed/embed-pieces';
import {
  keptWords,
  PICTURE_FAILED,
  PICTURE_SIDE,
  sendPicture,
  type ViewHandle,
} from '~/qr/files';
import { LinkCode } from '~/qr/link-code';
import { OutOfSight } from '~/qr/use-card';
import { Words } from '~/settings/parts';
import { Columns } from '~/pad/columns';
import { ListField, ListRow, Section } from '~/ui/list';
import { Icon } from '~/ui/icon';
import { Alone, Chips, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { buzz, Button, TextButton } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { STAGE_SPACE, sampleGround, sampleInk } from '~/ui/stage-look';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { Dot } from '~/ui/tiles';
import { copyLink, say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { PreviewBadge, PreviewButton, PreviewCard } from './button-preview';
import {
  COLOURS,
  STYLES,
  useOpenPage,
  useTipButton,
  type How,
} from './use-tip-button';

const TITLE = 'Tip button';
/** The ways to add it by where they go: their own names mean little to most people. */
const PLACES: { id: How; label: string; foot: string }[] = [
  {
    id: 'script',
    label: 'Most websites',
    foot: 'Paste it where the button should go.',
  },
  {
    id: 'iframe',
    label: 'Sites without scripts',
    foot: 'For sites that don’t allow scripts.',
  },
  {
    id: 'link',
    label: 'Just a link',
    foot: 'Works anywhere you can paste a link: a bio, an email, a menu.',
  },
  {
    id: 'qr',
    label: 'QR code',
    foot: 'Print it, or show it on a screen.',
  },
];
const FILLS = {
  purple: BRAND.purple,
  black: BRAND.black,
  white: BRAND.white,
} as const;

/** A tip button for any website: how it looks, and its code to copy. */
export function TipButtonPage({ start }: { start?: string }) {
  const { profile } = useRecipient();
  if (profile.pageState !== 'live' || profile.suspended)
    return (
      <Screen title={TITLE} small middle>
        <Alone
          icon="web"
          title="Your page isn’t open yet"
          body="The button works when people can open your page."
        >
          <Button
            kind="purple"
            label="Go to your page"
            href="/dashboard/page"
          />
        </Alone>
      </Screen>
    );
  return (
    <Make
      key={start}
      start={PLACES.find((one) => one.id === start)?.id ?? 'script'}
      handle={profile.handle}
    />
  );
}

function Make({ start, handle }: { start: How; handle: string }) {
  const t = useTheme();
  const page = useOpenPage(handle);
  const of = useTipButton(start);
  const { style, errors } = of;
  const place = PLACES.find((one) => one.id === of.how) ?? PLACES[0]!;
  const copy = of.linked ? 'Copy link' : 'Copy code';
  if (page.kind !== 'ok')
    return (
      <Screen title={TITLE} small middle={page.kind === 'failed'}>
        {page.kind === 'failed' ? (
          <LoadFailed onRetry={page.reload} />
        ) : (
          <RowBones rows={3} label="Loading your tip button" />
        )}
      </Screen>
    );
  const where = (
    <Section foot={place.foot}>
      <PullRow
        title="For"
        options={PLACES.map((one) => ({
          label: one.label,
          on: one.id === of.how,
          onPress: () => of.setHow(one.id),
        }))}
      />
    </Section>
  );
  return (
    <Screen title={TITLE} small columns testID="tip-button">
      {page.closed && (
        <Notice
          title="Your page isn’t taking tips right now"
          body="Buttons you’ve added say so, and work again when your page does."
        />
      )}
      <Columns
        aside={
          <>
            {!of.linked && (
              <Chips
                fill
                label="Kind"
                options={STYLES}
                value={style}
                onChange={of.setStyle}
              />
            )}
            {of.linked ? (
              <Section
                foot={
                  errors.amount || errors.tag ? (
                    <Words of={errors.amount ?? errors.tag ?? ''} />
                  ) : (
                    'People can still change the amount. The name tells you where a tip came from.'
                  )
                }
                bad={Boolean(errors.amount ?? errors.tag)}
              >
                <ListField
                  label="Start at, in ₦"
                  wrong={Boolean(errors.amount)}
                  keyboardType="number-pad"
                  autoComplete="off"
                  placeholder="Any amount"
                  value={of.startAt}
                  onChangeText={of.setStartAt}
                />
                <ListField
                  label="Name for this place"
                  wrong={!errors.amount && Boolean(errors.tag)}
                  maxLength={32}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="website"
                  value={of.place}
                  onChangeText={of.setPlace}
                />
              </Section>
            ) : style === 'card' ? (
              <Section
                name="Amounts on it"
                foot={errors.amounts}
                bad={Boolean(errors.amounts)}
              >
                {of.presets.map((minor) => {
                  const on = of.amounts.includes(minor);
                  return (
                    <ListRow
                      key={minor}
                      title={nairaLabel(minor)}
                      role="checkbox"
                      selected={on}
                      end={
                        on ? (
                          <Icon name="check" color={t.link} size={16} />
                        ) : null
                      }
                      onPress={() => {
                        buzz.step();
                        of.setAmount(minor, !on);
                      }}
                    />
                  );
                })}
              </Section>
            ) : (
              <Section foot={errors.label} bad={Boolean(errors.label)}>
                <ListRow
                  title="Colour"
                  end={
                    <View
                      accessibilityRole="radiogroup"
                      accessibilityLabel="Colour"
                      style={styles.dots}
                    >
                      {COLOURS.map((one) => (
                        <Dot
                          key={one.id}
                          name={one.label}
                          fill={FILLS[one.id]}
                          picked={of.colour === one.id}
                          onPress={() => of.setColour(one.id)}
                        />
                      ))}
                    </View>
                  }
                />
                {style === 'button' && (
                  <ListField
                    label="Words"
                    maxLength={EMBED_LABEL_MAX}
                    autoComplete="off"
                    clearButtonMode="while-editing"
                    value={of.label}
                    onChangeText={of.setLabel}
                  />
                )}
              </Section>
            )}
            {where}
            {of.how === 'qr' ? (
              <CodeActs of={of} handle={handle} />
            ) : (
              <View style={styles.acts}>
                <Button
                  full
                  kind="purple"
                  label={copy}
                  disabled={of.blocked}
                  onPress={() =>
                    void copyLink(
                      of.text,
                      of.linked ? 'Link copied' : 'Code copied',
                    )
                  }
                />
                <View style={styles.send}>
                  <TextButton
                    label="Send it to someone"
                    disabled={of.blocked}
                    onPress={() =>
                      void Share.share({ message: of.text }).catch(
                        () => undefined,
                      )
                    }
                  />
                </View>
              </View>
            )}
          </>
        }
      >
        <View
          testID="sample ground"
          style={[styles.view, { backgroundColor: sampleGround(t) }]}
        >
          {of.how === 'qr' ? (
            <View style={styles.sample}>
              <LinkCode link={of.qrLink} side={168} />
            </View>
          ) : of.linked ? (
            <Txt color={sampleInk(t)} center selectable>
              {of.text}
            </Txt>
          ) : (
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={of.said}
              style={styles.sample}
            >
              {style === 'card' ? (
                <PreviewCard {...of.card} night={false} />
              ) : style === 'badge' ? (
                <PreviewBadge colour={of.colour} />
              ) : (
                <PreviewButton label={of.words} colour={of.colour} />
              )}
            </View>
          )}
        </View>
      </Columns>
    </Screen>
  );
}

/** The code kept on the phone, or given to another app: with its words left off, so it fits any sign. */
function CodeActs({
  of,
  handle,
}: {
  of: ReturnType<typeof useTipButton>;
  handle: string;
}) {
  const picture = useRef<ViewHandle>(null);
  const [sending, setSending] = useState(false);
  const off = of.blocked || sending;
  const send = async (save: boolean) => {
    if (off) return;
    setSending(true);
    const how = await sendPicture(picture, {
      file: qrFileName(handle, of.tag ?? PAGE_LINK, 'png'),
      save,
      link: of.qrLink,
    });
    setSending(false);
    const said = how === 'failed' ? PICTURE_FAILED : keptWords(how);
    if (said) say(said);
  };
  return (
    <View style={styles.acts}>
      <Button
        full
        kind="purple"
        label="Save code"
        disabled={off}
        onPress={() => void send(true)}
      />
      <View style={styles.send}>
        <TextButton
          label="Share"
          disabled={off}
          onPress={() => void send(false)}
        />
      </View>
      <OutOfSight>
        <LinkCode ref={picture} flat link={of.qrLink} side={PICTURE_SIDE} />
      </OutOfSight>
    </View>
  );
}

const styles = StyleSheet.create({
  view: {
    minHeight: 150,
    justifyContent: 'center',
    padding: 20,
    marginBottom: STAGE_SPACE.sample,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  sample: { alignItems: 'center' },
  dots: { flexDirection: 'row', marginVertical: -4, marginRight: -5 },
  acts: { gap: 4, marginTop: STAGE_SPACE.acts },
  send: { alignSelf: 'center' },
});
