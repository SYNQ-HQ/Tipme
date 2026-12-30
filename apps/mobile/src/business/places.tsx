import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { BusinessDetail, BusinessLocationView } from '@tipme/contracts';
import { useCodes } from '@/components/dashboard-redesign/business-reads';
import { codeUrl, printedLink } from '@/lib/business-sign';
import {
  addLocation,
  closeLocation,
  updateLocation,
} from '@/lib/business/setup-api';
import {
  setupFieldErrors,
  suggestSlug,
  type SetupField,
} from '@/lib/business/setup-form';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { shareLink } from '~/giving/share';
import { WEB_ORIGIN } from '~/native/config';
import { Field } from '~/ui/field';
import { Bone, Card, Problem, Row } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { AddressField } from './address-field';
import { usePull } from './again';
import type { PartProps } from './page';
import {
  Acts,
  Caption,
  limitsNow,
  ListPanel,
  placesCovered,
  PlanFull,
  printHref,
} from './parts';
import { Ask, FAILED, Flow, SheetActs, Step, useRun } from './sheets';
import { placeSign } from './sign';
import { PlaceCode, useSaveSign, useSignLogo, WEB_HOST } from './sign-picture';

type Open =
  | { kind: 'add' }
  | { kind: 'full' }
  | { kind: 'edit' | 'close'; place: BusinessLocationView };

/** Each place with its code: save it, share its page, see it, change it. */
export function BusinessPlaces({ business, page }: PartProps) {
  const t = useTheme();
  const owner = business.you.role === 'owner';
  const verified = business.status === 'verified';
  const { answer, retry } = useCodes(business);
  usePull(retry);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const free = limitsNow(business);
  const { usage } = business;
  const full = usage && usage.locations.used >= usage.locations.limit;
  const codes = answer?.state === 'ready' ? answer.codes : null;
  const failed = answer !== null && answer.state !== 'ready';
  const logo = useSignLogo(codes?.business.logoPath);
  const { save, saving, stage } = useSaveSign();
  const closed = business.locations.filter((place) => place.closed);

  const fileOf = (place: BusinessLocationView) =>
    `tipme-${business.slug}-${place.slug}.png`;
  const download = (place: BusinessLocationView, url: string) =>
    save({
      sign: placeSign({
        url,
        business: business.name,
        place: place.name,
        link: printedLink(url),
        ink: SIGN_INKS[0],
        logo: Boolean(logo),
      }),
      logo: logo ?? null,
      file: fileOf(place),
      pixels: 1240,
    });
  const saved = (next: BusinessDetail, words: string) => {
    page.onChange(next);
    // A new place, or a new address, has another code.
    retry();
    close();
    say(words);
  };

  return (
    <>
      {(owner || verified) && (
        <View style={styles.acts}>
          {owner && (
            <Button
              label="Add a place"
              kind="white"
              small
              onPress={() => setOpen({ kind: full ? 'full' : 'add' })}
            />
          )}
          {verified && (
            <Button
              label="Print codes"
              kind="ground"
              small
              icon="print"
              href={printHref(business.id)}
            />
          )}
        </View>
      )}
      {!verified && (
        <Caption>
          {business.status === 'pending'
            ? `Codes are ready to print once TipMe verifies ${business.name}.`
            : 'You can’t print codes while the business is paused.'}
        </Caption>
      )}
      {business.locations
        .filter((place) => !place.closed)
        .map((place) => {
          const paused = free?.pausedLocationIds.includes(place.id) ?? false;
          const path = codes?.location.find(
            (entry) => entry.locationId === place.id,
          )?.path;
          const code = path ? codeUrl(WEB_ORIGIN, path) : '';
          const address = `/b/${business.slug}/${place.slug}`;
          return (
            <Card key={place.id} testID="business-place">
              <View style={styles.place}>
                {verified && !paused && (
                  <View style={styles.code}>
                    {code ? (
                      <PlaceCode
                        text={code}
                        label={`QR code for ${place.name}`}
                      />
                    ) : failed ? (
                      <Txt color={t.cardQuiet}>Didn’t load</Txt>
                    ) : (
                      <Bone height={124} />
                    )}
                  </View>
                )}
                <View style={styles.words}>
                  <Txt
                    kind="panel"
                    color={t.cardInk}
                    accessibilityRole="header"
                  >
                    {place.name}
                  </Txt>
                  {paused && free && (
                    <>
                      <Txt color={t.cardInk}>{placesCovered(free)}</Txt>
                      <Txt color={t.cardInk}>
                        Its printed code doesn’t work while it’s paused.
                      </Txt>
                    </>
                  )}
                  <Txt kind="small" color={t.cardQuiet}>
                    {place.address}
                  </Txt>
                  <Txt kind="small" weight={600} color={t.cardInk}>
                    {`${WEB_HOST}${address}`}
                  </Txt>
                </View>
              </View>
              <Acts>
                {code !== '' && !paused && (
                  <Button
                    label="Download"
                    hint={`The code for ${place.name}`}
                    kind="white"
                    small
                    busy={saving === fileOf(place)}
                    // The logo belongs on it: wait for that to load.
                    disabled={logo === undefined}
                    onPress={() => download(place, code)}
                  />
                )}
                {failed && !paused && (
                  <Button
                    label="Try again"
                    kind="white"
                    small
                    onPress={retry}
                  />
                )}
                {verified && !paused && (
                  <>
                    <Button
                      label="Share"
                      hint={place.name}
                      kind="card"
                      small
                      onPress={() => void shareLink(`${WEB_ORIGIN}${address}`)}
                    />
                    <Button
                      label="See it"
                      hint={place.name}
                      kind="card"
                      small
                      href={address}
                    />
                  </>
                )}
                <Button
                  label="Edit"
                  hint={place.name}
                  kind="card"
                  small
                  onPress={() => setOpen({ kind: 'edit', place })}
                />
              </Acts>
            </Card>
          );
        })}
      {closed.length > 0 && (
        <ListPanel title="Closed">
          {closed.map((place, i) => (
            <Row
              key={place.id}
              on="sheet"
              first={i === 0}
              title={place.name}
              small={place.address}
            />
          ))}
        </ListPanel>
      )}
      {stage}
      <Flow
        onClose={close}
        step={
          open === null ? null : open.kind === 'full' ? (
            <PlanFull kind="place" business={business} onClose={close} />
          ) : open.kind === 'close' ? (
            <Ask
              title={`Close ${open.place.name}?`}
              words="Its page stops showing. The people there stay on your team."
              yes="Close it"
              no="Keep it open"
              onClose={close}
              run={async () => {
                const result = await closeLocation(business.id, open.place.id);
                if (!result.ok) return FAILED;
                saved(result.data, `${open.place.name} is closed`);
              }}
            />
          ) : (
            <PlaceForm
              business={business}
              place={open.kind === 'edit' ? open.place : null}
              onFull={() => setOpen({ kind: 'full' })}
              onSaved={saved}
              onCloseIt={
                owner && open.kind === 'edit'
                  ? () => setOpen({ kind: 'close', place: open.place })
                  : undefined
              }
            />
          )
        }
      />
    </>
  );
}

function PlaceForm({
  business,
  place,
  onFull,
  onSaved,
  onCloseIt,
}: {
  business: BusinessDetail;
  /** Null: a new one. */
  place: BusinessLocationView | null;
  onFull: () => void;
  onSaved: (next: BusinessDetail, words: string) => void;
  onCloseIt?: () => void;
}) {
  const [name, setName] = useState(place?.name ?? '');
  const [slug, setSlug] = useState(place?.slug ?? '');
  const [slugTyped, setSlugTyped] = useState(place !== null);
  const [address, setAddress] = useState(place?.address ?? '');
  const [errors, setErrors] = useState<Partial<Record<SetupField, string>>>({});
  const { busy, problem, go } = useRun();
  const locked = place !== null && business.slugLocked;
  const save = async () => {
    setErrors({});
    const result = place
      ? await updateLocation(business.id, place.id, {
          name,
          address,
          ...(locked ? {} : { slug }),
        })
      : await addLocation(business.id, { name, slug, address });
    if (result.ok) return onSaved(result.data, place ? 'Saved' : 'Added');
    if (result.code === 'BUSINESS_LOCATION_LIMIT') return onFull();
    const told = setupFieldErrors(result, {
      locationAtTop: true,
      locationSlug: slug,
    });
    setErrors(told.fields);
    return told.form;
  };
  return (
    <Step title={place ? `Edit ${place.name}` : 'Add a place'} busy={busy}>
      <Field
        label="Name"
        value={name}
        maxLength={60}
        autoComplete="off"
        autoCapitalize="words"
        editable={!busy}
        problem={errors['location.name']}
        onChangeText={(text) => {
          setName(text);
          if (!slugTyped) setSlug(suggestSlug(text, 30));
        }}
      />
      <AddressField
        label="Address on TipMe"
        lead={`…/${business.slug}/`}
        value={slug}
        maxLength={30}
        editable={!locked && !busy}
        hint={
          locked ? 'It can’t change, so printed codes keep working.' : undefined
        }
        problem={errors['location.slug']}
        onChangeText={(text) => {
          setSlugTyped(true);
          setSlug(text.toLowerCase());
        }}
      />
      <Field
        label="Street address"
        value={address}
        maxLength={200}
        autoComplete="street-address"
        editable={!busy}
        problem={errors['location.address']}
        onChangeText={setAddress}
      />
      <Problem>{problem}</Problem>
      <SheetActs
        main={place ? 'Save' : 'Add it'}
        other={onCloseIt && 'Close this place'}
        busy={busy}
        onMain={() => void go(save)}
        onOther={onCloseIt}
      />
    </Step>
  );
}

const styles = StyleSheet.create({
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  place: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  code: { width: 124, minHeight: 44 },
  words: { flex: 1, minWidth: 170, gap: 3 },
});
