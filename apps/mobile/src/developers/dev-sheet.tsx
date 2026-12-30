import { useLocalSearchParams } from 'expo-router';
import { OnSheet } from '~/ui/theme';
import { Alone } from '~/ui/parts';
import { developerHref } from '@/lib/developers/developer-paths';
import { AppDetails, NewApp, NewSecret } from './app-sheet';
import { AppWithdraw } from './app-withdraw';
import { ChangeHook, NewHook, Signing } from './hook-sheet';
import { modeAsked } from './frame';
import { NewKey, ReplaceKey } from './key-sheet';
import { DevSaid } from './sheet-parts';

type Asked = Partial<Record<'what' | 'mode' | 'id' | 'key' | 'app', string>>;

/** What is made or changed in Developers: one sheet at a time, over the page it was opened from. */
export function DevSheet() {
  const asked = useLocalSearchParams<Asked>();
  return <OnSheet value>{sheetOf(asked)}</OnSheet>;
}

function sheetOf({ what, mode, id, key, app }: Asked) {
  switch (what) {
    case 'key':
      return <NewKey mode={modeAsked(mode) ?? 'test'} />;
    case 'replace':
      if (key) return <ReplaceKey id={key} />;
      break;
    case 'webhook':
      return id ? (
        <ChangeHook id={id} />
      ) : (
        <NewHook mode={modeAsked(mode) ?? 'test'} />
      );
    case 'signing':
      if (id) return <Signing id={id} />;
      break;
    case 'app':
      return id ? <AppDetails id={id} /> : <NewApp />;
    case 'secret':
      if (app) return <NewSecret id={app} />;
      break;
    case 'withdraw':
      if (app) return <AppWithdraw id={app} />;
  }
  return (
    <DevSaid title="" under={developerHref.home}>
      <Alone icon="search" title="We can’t find this page" />
    </DevSaid>
  );
}
