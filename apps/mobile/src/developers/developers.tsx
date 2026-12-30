import { useEffect, useState } from 'react';
import type { ApiKeyMode } from '@tipme/contracts';
import { devTabs, type DevTabId } from '@/lib/redesign-developers';
import { Screen } from '~/ui/screen';
import { Apps } from './apps';
import { howOf, TipButton } from './button';
import { Body, ModeSwitch, Tabs, useDevelopers, type Dev } from './frame';
import { Hooks } from './hooks';
import { Keys } from './keys';
import { Log } from './log';
import { Note } from './parts';
import { Start } from './start';
import { Usage } from './usage';

/** Apps were open when last read here, so its tab is drawn at once the next time. */
let appsSeen = false;

/** To another tab; `make`: with its form open, for that mode. */
export type Go = (tab: DevTabId, make?: ApiKeyMode) => void;

/**
 * Developers: one heading, its tabs, and Test or Live over all that has a mode. Each address opens it on
 * its own tab; from there the tabs change what is under them, so going back leaves Developers.
 */
export function Developers({
  tab: first,
  make = null,
  how,
}: {
  tab: DevTabId;
  /** A link asks for a new key or webhook at once, in this mode. */
  make?: ApiKeyMode | null;
  /** The tip button: which way of adding it is shown first. */
  how?: string;
}) {
  const of = useDevelopers(make);
  const { overview, mode, reload } = of;
  const [at, setAt] = useState({ tab: first, make });
  const { tab } = at;
  useEffect(() => {
    if (overview) appsSeen = overview.oauthApps;
  }, [overview]);
  const go: Go = (next, ask) => {
    if (ask && overview?.modes[ask]) of.setMode(ask);
    setAt({ tab: next, make: ask ?? null });
    // What was done on the tab before may have ticked a step.
    void reload();
  };

  const closed = of.value.kind === 'failed' && of.value.status === 404;
  // An app works in both modes, and the tip button in neither.
  const switches = !closed && tab !== 'apps' && tab !== 'button';
  const shut =
    overview && !overview.modes.live
      ? 'Live isn’t open yet. Test works fully.'
      : overview && !overview.modes.test
        ? 'Test isn’t open right now.'
        : null;
  const inside = (dev: Dev) => {
    const makes = at.make === dev.mode;
    switch (tab) {
      case 'start':
        return <Start dev={dev} go={go} />;
      case 'keys':
        return <Keys key={dev.mode} dev={dev} go={go} makes={makes} />;
      case 'hooks':
        return <Hooks key={dev.mode} dev={dev} go={go} makes={makes} />;
      case 'log':
        return <Log key={dev.mode} dev={dev} go={go} />;
      case 'usage':
        return <Usage key={dev.mode} dev={dev} />;
      case 'apps':
        return <Apps />;
      case 'button':
        return <TipButton start={howOf(how)} />;
    }
  };
  return (
    <Screen
      title="Developers"
      testID={`developers-${tab}`}
      reads={of.reads}
      end={
        switches ? (
          <ModeSwitch
            mode={mode}
            open={overview?.modes ?? null}
            onChange={(next) => {
              of.setMode(next);
              setAt({ tab, make: null });
            }}
          />
        ) : undefined
      }
    >
      {switches && shut && <Note>{shut}</Note>}
      {!closed && (
        <Tabs
          label="Developers"
          tabs={devTabs(overview?.oauthApps ?? appsSeen, tab)}
          now={tab}
          onChange={(next) => go(next)}
        />
      )}
      <Body of={of}>{inside}</Body>
    </Screen>
  );
}
