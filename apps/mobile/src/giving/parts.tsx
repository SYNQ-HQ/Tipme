import { useState, type FormEvent, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import {
  Bones,
  LoadFailed,
  Panel,
  Problem,
  Slip,
  useInk,
  words,
  type On,
} from '~/ui/parts';
import { Button, Press, type ButtonKind } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { BRAND, RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Icon } from '~/ui/icon';
import { placeOf } from './places';

/** The shared steps take a web form's submit only to stop the page from loading again. */
export const PRESSED = {
  preventDefault: () => undefined,
} as unknown as FormEvent<HTMLFormElement>;

type Organisation = Pick<GivingOrganisationDetail, 'id' | 'role' | 'name'>;

/** Buttons side by side while they fit, or in the middle under a picture. */
export const Acts = ({
  children,
  middle = false,
  top = true,
}: {
  children: ReactNode;
  middle?: boolean;
  /** Set off from the words above them; not at the head of a page. */
  top?: boolean;
}) => (
  <View style={[styles.acts, middle && styles.middle, top && styles.actsTop]}>
    {children}
  </View>
);

/** Quiet words on a white panel or sheet. */
export function Soft({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.sheetQuiet} style={styles.soft}>
      {words(children)}
    </Txt>
  );
}
/** The strong words among quiet ones. */
export function Strong({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Txt kind="small" weight={700} color={t.sheetInk}>
      {children}
    </Txt>
  );
}

/** Still reading, or the read failed: what stands in for a list. */
export function ListWait({
  failed,
  label,
  onRetry,
}: {
  failed: boolean;
  /** "Loading your branches" */
  label: string;
  onRetry: () => unknown;
}) {
  return failed ? (
    <LoadFailed onRetry={async () => void (await onRetry())} />
  ) : (
    <Panel>
      <Bones heights={[44, 52, 52]} label={label} on="sheet" />
    </Panel>
  );
}

export const Paused = ({ what, name }: { what: string; name: string }) => (
  <Slip title={`You can’t ${what} while TipMe has paused ${name}.`} />
);

/** Something only Giving Pro has. Only the owner can get it. */
export const WithPro = ({
  organisation: { id, role },
  title,
  children,
}: {
  organisation: Organisation;
  title: string;
  children: string;
}) => (
  <Panel title={title}>
    <Soft>{children}</Soft>
    {role === 'owner' ? (
      <Acts>
        <Button
          label="See Giving Pro"
          kind="purple"
          href={placeOf(id, 'plan')}
        />
      </Acts>
    ) : (
      <Soft>
        <Strong>Only the owner can get Giving Pro.</Strong>
      </Soft>
    )}
  </Panel>
);

/** Giving Free has no room for one more: what makes room, and what Giving Pro covers. */
export const Full = ({
  organisation: { id, role },
  owner,
  children,
  onClose,
}: {
  organisation: Organisation;
  /** The owner's name, when it is known. */
  owner?: string;
  children: string;
  onClose: () => void;
}) => (
  <>
    <Soft>{children}</Soft>
    <SheetActs>
      {role === 'owner' ? (
        <Button
          label="See Giving Pro"
          full
          href={placeOf(id, 'plan')}
          onPress={onClose}
        />
      ) : (
        <Soft>{`Ask the owner${owner ? `, ${owner}` : ''}.`}</Soft>
      )}
      <Button label="Not now" kind="quiet" full onPress={onClose} />
    </SheetActs>
  </>
);

/** The buttons that end a sheet, one under the other. */
export const SheetActs = ({ children }: { children: ReactNode }) => (
  <View style={styles.sheetActs}>{children}</View>
);

/** Two smaller ways on, under the main one. */
export const Pairbtns = ({ children }: { children: ReactNode }) => (
  <View style={styles.pairbtns}>{children}</View>
);

/**
 * Which sheet a screen has open. Two of the phone's own sheets can't change places at once, so a screen has
 * one, and what is in it changes; the last one stays while it slides away. `times` names each opening, so a
 * form starts afresh.
 */
export function useSheet<T>() {
  const [now, setNow] = useState<{
    what: T | null;
    open: boolean;
    times: number;
  }>({ what: null, open: false, times: 0 });
  return {
    ...now,
    show: (what: T) =>
      setNow(({ times }) => ({ what, open: true, times: times + 1 })),
    close: () => setNow((last) => ({ ...last, open: false })),
  };
}

export type Busy = { busy: boolean; setBusy: (busy: boolean) => void };
/** A sheet that can't be closed while what is in it waits for an answer. */
export function HeldSheet({
  children,
  ...rest
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  testID?: string;
  children: (busy: Busy) => ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet {...rest} busy={busy}>
      {children({ busy, setBusy })}
    </Sheet>
  );
}

/** Yes or no in a sheet, before something that can't simply be undone. */
export function Ask({
  children,
  yes,
  kind = 'black',
  no = 'Not now',
  run,
  onClose,
  busy,
  setBusy,
}: Busy & {
  children?: ReactNode;
  yes: string;
  kind?: ButtonKind;
  no?: string;
  /** What went wrong, in words; nothing once it is done, and whoever ran it closes the sheet. */
  run: () => Promise<string | undefined | void>;
  onClose: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setProblem(null);
    const wrong = await run();
    setBusy(false);
    if (wrong) setProblem(wrong);
  };
  return (
    <>
      {typeof children === 'string' ? <Soft>{children}</Soft> : children}
      <Problem>{problem}</Problem>
      <SheetActs>
        <Button
          label={yes}
          kind={kind}
          full
          busy={busy}
          onPress={() => void go()}
        />
        <Button
          label={no}
          kind="quiet"
          full
          disabled={busy}
          onPress={onClose}
        />
      </SheetActs>
    </>
  );
}

/** A white list of rows. */
export const ListPanel = ({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) => (
  <Panel title={title} style={title ? undefined : styles.list}>
    {children}
  </Panel>
);

/** Small words on the coloured ground, under a card. */
export function Caption({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.ink} style={styles.caption}>
      {children}
    </Txt>
  );
}

/** A line of a white list with something to do about it. */
export function Acted({
  title,
  small,
  before,
  first,
  children,
}: {
  title: string;
  small?: ReactNode;
  before?: ReactNode;
  first?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View
      style={[
        styles.acted,
        first ? null : { borderTopWidth: 1, borderTopColor: t.sheetLine },
      ]}
    >
      {before}
      <View style={styles.grow} accessible>
        <Txt kind="strong" color={t.sheetInk}>
          {title}
        </Txt>
        {small ? (
          <Txt kind="tiny" color={t.sheetQuiet}>
            {small}
          </Txt>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** What someone wrote, on lilac in every look. */
export const Said = ({ children }: { children: string }) => (
  <View style={styles.said}>
    <Txt weight={700} color={BRAND.black} style={styles.saidWords}>
      {children}
    </Txt>
  </View>
);

/** Big white money on a card, small words about it under. */
export function Big({
  children,
  on = 'card',
}: {
  children: ReactNode;
  on?: On;
}) {
  const c = useInk(on);
  return (
    <Txt kind="big" color={c.ink}>
      {children}
    </Txt>
  );
}

/** A field that opens its choices under itself: the phone's kit has no select. */
export function Fold({
  label,
  now,
  empty = false,
  disabled = false,
  children,
}: {
  label: string;
  /** What is chosen, in words. */
  now: string;
  /** Nothing chosen yet. */
  empty?: boolean;
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.fold}>
      <Txt kind="small" weight={600} color={t.sheetInk}>
        {label}
      </Txt>
      <Press
        give={1}
        disabled={disabled}
        accessibilityLabel={`${label}, ${now}`}
        accessibilityState={{ expanded: open, disabled }}
        onPress={() => setOpen(!open)}
        style={[
          styles.foldNow,
          {
            borderColor: open ? BRAND.purple : '#8b8596',
            backgroundColor: t.look === 'dark' ? BRAND.black : BRAND.white,
            opacity: disabled ? 0.6 : 1,
          },
        ]}
      >
        <Txt
          weight={600}
          color={empty ? t.sheetQuiet : t.sheetInk}
          style={styles.grow}
        >
          {now}
        </Txt>
        <View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}>
          <Icon name="chev" color={t.sheetInk} size={18} />
        </View>
      </Press>
      {open && children(() => setOpen(false))}
    </View>
  );
}

const styles = StyleSheet.create({
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  actsTop: { marginTop: 16 },
  middle: { justifyContent: 'center' },
  soft: { marginTop: 6 },
  sheetActs: { gap: 8, marginTop: 18 },
  acted: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 8,
  },
  list: { paddingVertical: 8 },
  caption: { paddingHorizontal: 8 },
  pairbtns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  grow: { flex: 1, minWidth: 0 },
  said: {
    marginTop: 10,
    marginBottom: 4,
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: BRAND.lilac,
  },
  saidWords: { fontSize: 20, lineHeight: 25, letterSpacing: -0.6 },
  fold: { marginTop: 16, gap: 6 },
  foldNow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: Math.max(54, TAP),
    paddingVertical: 12,
    paddingHorizontal: 15,
    borderWidth: 1.5,
    borderRadius: RADIUS.field,
    borderCurve: 'continuous',
  },
});
