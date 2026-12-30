import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import type { BusinessLocationView } from '@tipme/contracts';
import { codeUrl } from '@/lib/business-sign';
import { shareLink } from '~/giving/share';
import { useOpenRow } from '~/pad/beside';
import { Pairs, usePairs } from '~/pad/columns';
import { WEB_ORIGIN } from '~/native/config';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { FirstOf } from '~/pad/two';
import { Alone, Bone, Notice } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { limitsNow, placesCovered } from './parts';
import { inBusiness, type InBusiness } from './place';
import { PlaceCode } from './sign-picture';

export const CODES = '/dashboard/business/codes';
const NEW = '/dashboard/business/place';
/** A code in a list: enough to know it by, and to scan from the screen. */
const SIDE = 64;

/** Each place with its code: its page to share, and its name and address to change. */
export const Codes = inBusiness('Codes', Drawn, { small: false });
/** On an iPad the places have all of the page until one of them, or Print, is opened beside them. */
export const CodesBeside = () => <FirstOf list={<Codes />} draw={() => null} />;
/** Which row of the list an address is in: a place, or `print`. */
export function codeRow(path: string): string | null | undefined {
  if (path === CODES) return null;
  if (!path.startsWith(`${CODES}/`)) return undefined;
  return path.split('/').at(-1);
}

function Drawn({ business, codes, owner }: InBusiness) {
  const router = useRouter();
  const beside = useOpenRow(null, true);
  const pairs = usePairs();
  const verified = business.status === 'verified';
  const free = limitsNow(business);
  const read = codes.answer?.state === 'ready' ? codes.answer.codes : null;
  const failed = codes.answer !== null && !read;
  const open = business.locations.filter((place) => !place.closed);
  const closed = business.locations.filter((place) => place.closed);
  const urlOf = (place: BusinessLocationView) => {
    const path = read?.location.find(
      (one) => one.locationId === place.id,
    )?.path;
    return path ? codeUrl(WEB_ORIGIN, path) : null;
  };
  return (
    <Screen
      title="Codes"
      testID="business-codes"
      columns={pairs}
      reads={[{ reload: async () => codes.retry() }]}
      act={
        owner
          ? {
              label: 'Add a place',
              icon: 'plus',
              onPress: () => router.push(NEW as never),
            }
          : null
      }
    >
      {!verified && (
        <Notice
          quiet
          icon="clock"
          body={
            business.status === 'pending'
              ? 'Codes work once TipMe has checked your business.'
              : 'Codes don’t work while the business is paused.'
          }
        />
      )}
      {verified && failed && (
        <Notice
          body="Your codes didn’t load."
          action={{ label: 'Try again', onPress: codes.retry }}
        />
      )}
      {open.length === 0 && (
        <Alone
          icon="shop"
          title="No open place"
          body="Add one to have a code for it."
        >
          {owner && <Button kind="purple" label="Add a place" href={NEW} />}
        </Alone>
      )}
      <Pairs testID="places">
        {open.map((place) => {
          const paused = free?.pausedLocationIds.includes(place.id) ?? false;
          const works = verified && !paused;
          const address = `${WEB_ORIGIN}/b/${business.slug}/${place.slug}`;
          return (
            <Section
              key={place.id}
              testID="business-place"
              foot={
                paused && free
                  ? `${placesCovered(free)} Its printed code doesn’t work while it’s paused.`
                  : undefined
              }
            >
              {[
                <Place
                  key="place"
                  place={place}
                  url={works ? urlOf(place) : null}
                  coming={works && !failed}
                />,
                works && (
                  <ListRow
                    key="share"
                    title="Share"
                    label={`Share ${place.name}`}
                    end={<ShareMark />}
                    onPress={() =>
                      void shareLink(address, `${business.name}, ${place.name}`)
                    }
                  />
                ),
                <ListRow
                  key="edit"
                  title="Edit"
                  label={`Edit ${place.name}`}
                  href={`${CODES}/place/${place.id}`}
                  open={beside === place.id}
                />,
              ].filter(Boolean)}
            </Section>
          );
        })}
      </Pairs>
      <Pairs>
        {verified && open.length > 0 && (
          <Section>
            <ListRow
              title="Print codes"
              href={`${CODES}/print`}
              open={beside === 'print'}
            />
          </Section>
        )}
        {closed.length > 0 && (
          <Section name="Closed">
            {closed.map((place) => (
              <ListRow
                key={place.id}
                title={place.name}
                small={place.address}
                ink="quiet"
              />
            ))}
          </Section>
        )}
      </Pairs>
    </Screen>
  );
}

const ShareMark = () => <Icon name="share" color={useTheme().link} size={20} />;

function Place({
  place,
  url,
  coming,
}: {
  place: BusinessLocationView;
  /** Null while its code isn't there: not read yet, or it wouldn't work. */
  url: string | null;
  coming: boolean;
}) {
  const t = useTheme();
  return (
    <View style={styles.place}>
      {url ? (
        <PlaceCode text={url} side={SIDE} label={`QR code for ${place.name}`} />
      ) : (
        coming && <Bone width={SIDE} height={SIDE} />
      )}
      <View style={styles.words} accessible>
        <Txt weight={600} color={t.cardInk}>
          {place.name}
        </Txt>
        <Txt kind="small" color={t.cardQuiet}>
          {place.address}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: {
    flexDirection: 'row',
    alignItems: 'center',
    // The code brings 7 of its own on every side.
    gap: 7,
    paddingVertical: 5,
    paddingLeft: 9,
    paddingRight: 16,
  },
  words: { flex: 1, gap: 1 },
});
