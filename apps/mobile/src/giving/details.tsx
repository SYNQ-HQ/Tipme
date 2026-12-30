import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GIVING_ORG_TYPES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  useGivingImage,
  useGivingProfile,
  type ProfileDraft,
} from '@/app/dashboard/giving/sections/use-giving-profile';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { useOnline } from '@/components/use-online';
import {
  askedLine,
  lookLine,
  profileWords,
} from '@/lib/redesign-giving-details';
import { detailsLine, whyNot } from '@/lib/redesign-giving-start';
import { Logo } from '~/ui/avatar';
import { Field } from '~/ui/field';
import { Dot, Pair, Panel, Problem, Row } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Sheet } from '~/ui/sheet';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Select } from './choose';
import type { Opened } from './page';
import { ListPanel, PRESSED, SheetActs, Soft, useSheet } from './parts';
import { placeOf } from './places';
import { GivingRoute } from './route';

const { types: TYPES, checkFields: CHECK_FIELDS } = GIVING_COPY.setup;
type Picture = 'logo' | 'cover';

/**
 * Where TipMe's check stands, the look of the page, what people are asked and how gifts reach them, then
 * the page's pictures, words and contact.
 */
export function GivingDetails({
  organisation,
  page,
  toRoute,
}: Opened & {
  /** The address asks how gifts reach them. */
  toRoute: boolean;
}) {
  const t = useTheme();
  const { id } = organisation;
  const line = detailsLine(organisation);
  return (
    <Screen
      title="Details"
      testID="giving-details"
      reads={[{ reload: page.refresh }]}
    >
      <ListPanel>
        <Row
          first
          on="sheet"
          title={line.title}
          small={line.now}
          href={line.opens ? placeOf(id, 'check') : undefined}
          after={
            line.needsYou && (
              <Dot label="Needs your attention" color={t.sheetLink} />
            )
          }
        />
        <Row
          on="sheet"
          title="The look of your page"
          small={lookLine(organisation)}
          href={placeOf(id, 'look')}
        />
        <Row
          on="sheet"
          title="What people are asked"
          small={askedLine(organisation.plan)}
          href={placeOf(id, 'ask')}
        />
        {organisation.status === 'verified' && (
          <GivingRoute organisation={organisation} asked={toRoute} />
        )}
      </ListPanel>
      <Profile organisation={organisation} page={page} />
    </Screen>
  );
}

/** The page's pictures, its name and words, and who TipMe writes to. */
function Profile({ organisation, page }: Opened) {
  const t = useTheme();
  const props = { organisation, onChange: page.onChange };
  const {
    pending,
    canRename,
    draft,
    setDraft,
    errors,
    line,
    busy,
    host,
    save,
  } = useGivingProfile(props);
  const online = useOnline();
  const logo = useGivingImage({ ...props, kind: 'logo' });
  const cover = useGivingImage({ ...props, kind: 'cover' });
  const pictures = { logo, cover };
  const sheet = useSheet<Picture>();
  const kind = sheet.what ?? 'logo';
  const { name } = organisation;
  const failed = line.tone === 'error' ? line.text : '';
  const field = (key: Exclude<keyof ProfileDraft, 'type'>) => ({
    value: draft[key],
    problem: profileWords(key, errors[key]),
    onChangeText: (next: string) =>
      setDraft((was) => ({ ...was, [key]: next })),
  });
  return (
    <Panel>
      {cover.shown ? (
        <Image
          source={cover.shown}
          style={styles.cover}
          contentFit="cover"
          accessible={false}
        />
      ) : (
        <View style={[styles.cover, { backgroundColor: BRAND.lilac }]} />
      )}
      <View style={styles.pictures}>
        <View style={[styles.logo, { backgroundColor: t.sheet }]}>
          <Logo name={name} src={logo.shown} size={72} />
        </View>
        <View style={styles.change}>
          {(['logo', 'cover'] as const).map((one) => (
            <Button
              key={one}
              label={pictures[one].key ? `Change ${one}` : `Add a ${one}`}
              kind="quiet"
              small
              onPress={() => sheet.show(one)}
            />
          ))}
        </View>
      </View>
      <Soft>JPEG, PNG or WebP, up to 5 MB each.</Soft>

      {canRename ? (
        <>
          <Field label="Name" maxLength={80} {...field('name')} />
          <Field
            label="Address on TipMe"
            lead={`${host}/give/`}
            maxLength={40}
            autoCapitalize="none"
            autoCorrect={false}
            hint="You can change these until TipMe verifies you."
            {...field('slug')}
          />
          <Select
            label="Kind of organisation"
            options={GIVING_ORG_TYPES.map((type) => ({
              id: type,
              label: TYPES[type],
            }))}
            value={draft.type}
            onChange={(type) => setDraft((was) => ({ ...was, type }))}
          />
        </>
      ) : (
        <View style={styles.part}>
          <Pair label="Name" first>
            {name}
          </Pair>
          <Pair label="Address">{`${host}/give/${organisation.slug}`}</Pair>
          <Pair label="Kind">{TYPES[organisation.type]}</Pair>
          <Soft>
            {pending
              ? 'Only the owner can change these.'
              : 'TipMe checked these. Ask TipMe to change your name or kind. The address stays, so printed codes keep working.'}
          </Soft>
          {!pending && (
            <TextButton
              label="Ask TipMe"
              href="/dashboard/help"
              color={t.sheetLink}
            />
          )}
        </View>
      )}
      <Field
        label="About, if you like"
        multiline
        maxLength={500}
        hint="A line or two people read on your page."
        {...field('description')}
      />

      <View style={styles.part}>
        <Txt kind="strong" color={t.sheetInk} accessibilityRole="header">
          Contact for TipMe
        </Txt>
        <Soft>People who give don’t see this.</Soft>
      </View>
      <Field
        label="Name"
        maxLength={80}
        autoComplete="name"
        {...field('contactName')}
      />
      <Field
        label="Email"
        maxLength={254}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        {...field('contactEmail')}
      />
      <Field
        label="Phone, if you like"
        maxLength={32}
        keyboardType="phone-pad"
        autoComplete="tel"
        {...field('contactPhone')}
      />
      {/* The fields may be off the screen, so what is marked there is said here too. */}
      <Problem>
        {failed && failed !== CHECK_FIELDS
          ? `We couldn’t save it. ${whyNot(failed)}`
          : Object.keys(errors).length > 0
            ? CHECK_FIELDS
            : null}
      </Problem>
      <SheetActs>
        <Button
          label="Save"
          kind="purple"
          full
          busy={busy}
          disabled={!online}
          onPress={() =>
            void save(PRESSED).then((saved) => saved && say('Saved'))
          }
        />
      </SheetActs>
      <PictureSheet
        key={sheet.times}
        open={sheet.open}
        kind={kind}
        name={name}
        image={pictures[kind]}
        onClose={sheet.close}
      />
    </Panel>
  );
}

/** Choosing a picture, and what of it shows: the shared picker and its checks. */
function PictureSheet({
  open,
  kind,
  name,
  image: { key, shown, busy, save },
  onClose,
}: {
  open: boolean;
  kind: Picture;
  name: string;
  image: ReturnType<typeof useGivingImage>;
  onClose: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  return (
    <Sheet
      open={open}
      title={`Your ${kind}`}
      busy={busy || choosing}
      onClose={onClose}
      testID="giving-picture"
    >
      <ImagePicker
        kind={kind}
        hasImage={Boolean(key)}
        tile={
          kind === 'logo' ? (
            <Logo name={name} src={shown} size={88} />
          ) : (
            shown && (
              <Image
                source={shown}
                style={styles.coverNow}
                contentFit="cover"
                accessible={false}
              />
            )
          )
        }
        limits="JPEG, PNG or WebP, up to 5 MB. TipMe removes hidden details, such as where it was taken."
        onSave={async (picture) => {
          const saved = await save(picture);
          if (saved.ok) {
            say(kind === 'logo' ? 'Logo saved' : 'Cover saved');
            onClose();
          }
          return saved;
        }}
        disabled={busy}
        keepAlpha={kind === 'logo'}
        onActiveChange={setChoosing}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  cover: { width: '100%', height: 110, borderRadius: RADIUS.field },
  coverNow: { width: 160, height: 60, borderRadius: 12 },
  pictures: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    marginTop: -28,
    paddingLeft: 12,
  },
  logo: { padding: 4, borderRadius: 26 },
  change: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  part: { marginTop: 20 },
});
