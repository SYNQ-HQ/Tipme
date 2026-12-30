import { OwnFrame } from '~/pad/frame';
import { QR } from '~/pad/places';
import { More } from '~/shell/more';
import { useShell } from '~/shell/session';
import { PlaceTabs } from '~/shell/tabs';

/** A sheet opened by a link has Home under it. */
export const unstable_settings = { anchor: '(home)' };

/**
 * Four places and Search, in the phone's own bar. What you do (withdraw, change your account) isn't a place: it
 * rises over these. A tablet has them at its side.
 */
export default function Tabs() {
  const { profile, needsFix } = useShell();
  // A login with only a business has no Home, Tips, QR or Page: its places are its first page.
  if (!profile) return <More />;
  return (
    <OwnFrame>
      <PlaceTabs
        search
        places={[
          {
            name: '(home)',
            label: 'Home',
            icon: 'home',
            fix: ['/dashboard', '/dashboard/withdraw'].some((href) =>
              needsFix.has(href),
            ),
          },
          { name: '(tips)', label: 'Tips', icon: 'tips' },
          { name: '(qr)', label: QR, icon: 'qr' },
          { name: '(page)', label: 'Page', icon: 'page' },
        ]}
      />
    </OwnFrame>
  );
}
