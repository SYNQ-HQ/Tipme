import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { placeOf } from '@/lib/redesign-settings';
import { go, onPage } from '~/native/go';
import { SettingsPart } from '~/settings/settings';

const SETTINGS = '/dashboard/settings';
/** The parts with an address of their own here; the website's other names for them lead there. */
const PARTS = ['data', 'notifications', 'paid', 'plan', 'security'];

/** An address in Settings that other pages and emails use: where that is on an iPhone. */
export default function SettingsPartScreen() {
  const router = useRouter();
  const { part } = useLocalSearchParams<{ part: string }>();
  // What people see of someone is in the Page tab here.
  const page = onPage(part);
  useEffect(() => {
    if (page) go(router, page, 'replace');
  }, [page, router]);
  if (page) return null;
  const place = placeOf(part);
  if (place.part && PARTS.includes(place.part))
    return (
      <Redirect
        href={
          `${SETTINGS}/${place.part}${
            place.sheet
              ? `?open=${place.sheet}`
              : part === 'get-paid'
                ? '?open=bank'
                : ''
          }` as never
        }
      />
    );
  return <SettingsPart key={part} id={part} />;
}
