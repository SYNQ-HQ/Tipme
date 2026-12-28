import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GIFT_STATUSES,
  type GiftRow,
  type GivingBranchRow,
  type GivingCategoryRow,
  type GivingOrganisationDetail,
  type GivingPage,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { givingMay } from '@tipme/domain';
import { usePanel } from '@/components/dashboard/use-panel';
import { useOnline } from '@/components/use-online';
import { giftsCsvPath, giftsPath } from '@/lib/giving/dashboard-api';
import { lagosToday } from '@/lib/giving/dashboard-period';
import {
  listGivingBranches,
  listGivingCategories,
} from '@/lib/giving/setup-api';
import { timeOf } from '@/lib/lagos-time';
import {
  STATUS_WORDS,
  filterChips,
  groupGifts,
  type GiftFilters,
} from '@/lib/redesign-giving-gifts';
import { apiDownload, apiFetch } from '@/lib/session-client';
import { Search } from '~/ui/field';
import { Heart } from '~/ui/heart';
import { Icon } from '~/ui/icon';
import { Bones, Card, LoadFailed, Problem } from '~/ui/parts';
import { Button, Press } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Sheet } from '~/ui/sheet';
import { RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { DayField, Select } from './choose';
import { GiftLine, GiftSheet, seesBranches, useOpenGift } from './gift';
import { useLagosToday } from './lagos-day';
import { useReadAgain, type ReadAgain } from './page';
import { Acts, SheetActs } from './parts';
import { sharePage } from './share';

const T = GIVING_COPY.dashboard.transactions;
const EMPTY: GiftFilters = {
  q: '',
  categoryId: '',
  branchId: '',
  status: '',
  from: '',
  to: '',
};
/** Typing stops this long before the search is asked. */
const PAUSE_MS = 300;

/** Every gift under its day, searched by reference, filtered and downloaded. */
export function GivingGifts({
  organisation,
  giftId,
}: {
  organisation: GivingOrganisationDetail;
  /** The gift whose sheet is open at first: an address may name one. */
  giftId?: string;
}) {
  const t = useTheme();
  const online = useOnline();
  const gift = useOpenGift(giftId);
  const branches = seesBranches(organisation);
  const lists = useLists(organisation.id, branches);
  const [filters, setFilters] = useState<GiftFilters>(EMPTY);
  const [typed, setTyped] = useState('');
  const [filtering, setFiltering] = useState(false);
  const [file, setFile] = useState('');
  const reload = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setFilters((last) =>
          last.q === typed.trim() ? last : { ...last, q: typed.trim() },
        ),
      PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [typed]);
  const [preparing, setPreparing] = useState(false);
  const download = async () => {
    setPreparing(true);
    setFile(T.preparing);
    const { ok } = await apiDownload(
      giftsCsvPath(organisation.id, filters),
      `tipme-giving-${lagosToday()}.csv`,
    );
    setPreparing(false);
    setFile(ok ? T.downloaded : T.downloadFailed);
  };
  const chips = filterChips(filters, lists);
  const path = giftsPath(organisation.id, filters);
  return (
    <Screen
      title="Gifts"
      testID="giving-gifts"
      reads={[{ reload: async () => reload.current?.() }]}
    >
      <Card>
        <Search
          label="Search by reference"
          placeholder="Reference, like 7K2M"
          autoCapitalize="characters"
          maxLength={20}
          value={typed}
          onChangeText={setTyped}
        />
        <View style={styles.tools}>
          <Button
            label="Filter"
            kind="card"
            small
            onPress={() => setFiltering(true)}
          />
          {givingMay(organisation.role, 'export') && (
            <Button
              label="Download"
              kind="card"
              small
              busy={preparing}
              disabled={!online}
              onPress={() => void download()}
            />
          )}
        </View>
        {file !== '' && (
          <Txt
            kind="small"
            color={t.cardQuiet}
            accessibilityLiveRegion="polite"
            style={styles.file}
          >
            {file}
          </Txt>
        )}
      </Card>
      {chips.length > 0 && (
        <View style={styles.chips} accessibilityLabel="Filters">
          {chips.map(({ key, words }) => (
            <Press
              key={key}
              accessibilityLabel={`${words}, remove`}
              onPress={() => setFilters({ ...filters, [key]: '' })}
              style={[styles.chip, { backgroundColor: t.tile }]}
            >
              <Txt kind="small" weight={700} color={t.ink}>
                {words}
              </Txt>
              <Icon name="x" color={t.ink} size={16} />
            </Press>
          ))}
        </View>
      )}
      <List
        // Its own reads for its own filters: never the last ones' gifts under these.
        key={path}
        path={path}
        more={(cursor) => giftsPath(organisation.id, { ...filters, cursor })}
        filtered={Object.values(filters).some(Boolean)}
        organisation={organisation}
        online={online}
        onOpen={gift.show}
        onClear={() => {
          setTyped('');
          setFilters(EMPTY);
        }}
        readAgain={reload}
      />
      <Filters
        open={filtering}
        lists={lists}
        branches={branches}
        filters={filters}
        onClose={() => setFiltering(false)}
        onShow={(chosen) => {
          setFiltering(false);
          setFilters({ ...chosen, q: typed.trim() });
        }}
      />
      <GiftSheet organisation={organisation} gift={gift} />
    </Screen>
  );
}

/** What there is to filter by. A list that doesn't load only leaves its choice out. */
function useLists(id: string, branches: boolean) {
  const [categories, setCategories] = useState<GivingCategoryRow[]>([]);
  const [places, setPlaces] = useState<GivingBranchRow[]>([]);
  useEffect(() => {
    void listGivingCategories(id).then(
      (found) => found.ok && setCategories(found.data),
    );
    if (branches)
      void listGivingBranches(id).then(
        (found) => found.ok && setPlaces(found.data),
      );
  }, [id, branches]);
  return { categories, branches: places };
}

function List({
  path,
  more: pathAfter,
  filtered,
  organisation,
  online,
  onOpen,
  onClear,
  readAgain,
}: {
  path: string;
  more: (cursor: string) => string;
  filtered: boolean;
  organisation: GivingOrganisationDetail;
  online: boolean;
  onOpen: (giftId: string) => void;
  onClear: () => void;
  readAgain: ReadAgain;
}) {
  const t = useTheme();
  const today = useLagosToday();
  const [later, setLater] = useState<GivingPage<GiftRow> | null>(null);
  const { data, error, reload } = usePanel<GivingPage<GiftRow>>(path, {
    // Not once someone has read on: the first page moving would leave a gap before the next.
    resync: later === null,
  });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useReadAgain(
    readAgain,
    // Pulled down: from the newest again.
    useCallback(async () => {
      await reload();
      setLater(null);
    }, [reload]),
  );
  if (!data)
    return error ? (
      <LoadFailed onRetry={reload} />
    ) : (
      <Card>
        <Bones heights={[24, 52, 52, 52, 52]} label="Loading gifts" />
      </Card>
    );
  const rows = [...data.rows, ...(later?.rows ?? [])];
  const next = later ? later.next : data.next;
  const showMore = async () => {
    if (!next) return;
    setBusy(true);
    setFailed(false);
    const result = await apiFetch<GivingPage<GiftRow>>(pathAfter(next));
    if (result.ok)
      setLater((last) => ({
        rows: [...(last?.rows ?? []), ...result.data.rows],
        next: result.data.next,
      }));
    else setFailed(true);
    setBusy(false);
  };
  if (rows.length === 0)
    return filtered ? (
      <Card>
        <Txt kind="lead" color={t.cardInk} accessibilityLiveRegion="polite">
          No gift matches
        </Txt>
        <Txt color={t.cardQuiet} style={styles.under}>
          Check the reference, or clear the filters.
        </Txt>
        <Acts>
          <Button label="Clear" kind="white" small onPress={onClear} />
        </Acts>
      </Card>
    ) : (
      <Card style={styles.none}>
        <Heart mood="wonder" />
        <Txt kind="lead" color={t.cardInk} center>
          No gifts yet
        </Txt>
        <Txt color={t.cardQuiet} center>
          They show here as people give.
        </Txt>
        {/* Not before TipMe verifies it: there is no page to share yet. */}
        {organisation.status !== 'pending' && (
          <Acts middle>
            <Button
              label="Share your giving page"
              kind="white"
              onPress={() => void sharePage(organisation)}
            />
          </Acts>
        )}
      </Card>
    );
  const branches = seesBranches(organisation);
  return (
    <>
      <Card label="Gifts, newest first">
        {groupGifts(rows, today).map(({ title, gifts }, i) => (
          <View key={title} style={i > 0 ? styles.group : undefined}>
            <Txt kind="card" color={t.cardInk} accessibilityRole="header">
              {title}
            </Txt>
            {gifts.map((gift, n) => (
              <GiftLine
                key={gift.id}
                first={n === 0}
                gift={gift}
                when={timeOf(gift.createdAt)}
                branches={branches}
                onOpen={onOpen}
              />
            ))}
          </View>
        ))}
      </Card>
      {next && (
        <>
          {failed && (
            <Txt
              kind="small"
              weight={600}
              color={t.ink}
              accessibilityLiveRegion="assertive"
            >
              The rest didn’t load.
            </Txt>
          )}
          <Button
            label={failed ? 'Try again' : 'Show more'}
            kind="ground"
            full
            busy={busy}
            disabled={!online}
            onPress={() => void showMore()}
          />
        </>
      )}
    </>
  );
}

const STATUSES = [...GIFT_STATUSES]
  .sort((a, b) => Number(b === 'successful') - Number(a === 'successful'))
  .map((id) => ({ id, label: STATUS_WORDS[id] }));
const named = (all: readonly { id: string; name: string }[]) =>
  all.map(({ id, name }) => ({ id, label: name }));

function Filters({ open, ...rest }: FilterProps & { open: boolean }) {
  return (
    <Sheet
      open={open}
      title="Filter gifts"
      onClose={rest.onClose}
      testID="gift-filters"
    >
      {/* What was picked last time and not shown is forgotten. */}
      <FilterForm key={String(open)} {...rest} />
    </Sheet>
  );
}

type FilterProps = {
  lists: ReturnType<typeof useLists>;
  branches: boolean;
  filters: GiftFilters;
  onClose: () => void;
  onShow: (chosen: GiftFilters) => void;
};
function FilterForm({ lists, branches, filters, onShow }: FilterProps) {
  const [chosen, setChosen] = useState(filters);
  const [today] = useState(() => lagosToday());
  const set = (change: Partial<GiftFilters>) =>
    setChosen({ ...chosen, ...change });
  const wrong = Boolean(chosen.from && chosen.to && chosen.from > chosen.to);
  return (
    <>
      <Select
        label="What it was for"
        options={[{ id: '', label: 'Everything' }, ...named(lists.categories)]}
        value={chosen.categoryId}
        onChange={(categoryId) => set({ categoryId })}
      />
      {branches && (
        <Select
          label="Branch"
          options={[
            { id: '', label: 'Every branch' },
            ...named(lists.branches),
          ]}
          value={chosen.branchId}
          onChange={(branchId) => set({ branchId })}
        />
      )}
      <Select<GiftFilters['status']>
        label="Status"
        options={[{ id: '', label: 'Any' }, ...STATUSES]}
        value={chosen.status}
        onChange={(status) => set({ status })}
      />
      <DayField
        label="From"
        value={chosen.from}
        max={today}
        onChange={(from) => set({ from })}
      />
      <DayField
        label="To"
        value={chosen.to}
        min={chosen.from || undefined}
        max={today}
        onChange={(to) => set({ to })}
      />
      {wrong && <Problem>The last day is before the first one.</Problem>}
      <SheetActs>
        <Button
          label="Show gifts"
          full
          disabled={wrong}
          onPress={() => onShow(chosen)}
        />
      </SheetActs>
    </>
  );
}

const styles = StyleSheet.create({
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  file: { marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: TAP,
    paddingHorizontal: 16,
    borderRadius: RADIUS.full,
  },
  none: { alignItems: 'center', gap: 6 },
  under: { marginTop: 4 },
  group: { marginTop: 18 },
});
