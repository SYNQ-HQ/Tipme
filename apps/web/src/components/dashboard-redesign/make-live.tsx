'use client';
import type { MyProfile } from '@tipme/contracts';
import { usePageStateOf } from '@/app/dashboard/settings/sections/use-my-page';

/**
 * "Make my page live" on Settings itself (28 Dec 2026): the notice's link led to the part already on
 * screen, so pressing it did nothing. Here it turns the page on, as the switch further down does.
 */
export function MakeLive({
  label,
  say,
  ...page
}: {
  label: string;
  profile: MyProfile;
  setProfile: (profile: MyProfile) => void;
  say: (words: string) => void;
}) {
  const state = usePageStateOf(page);
  return (
    <>
      <button
        type="button"
        className="dr-btn dr-btn--black dr-btn--small"
        aria-busy={state.busy}
        onClick={async () => {
          if (!state.busy && (await state.toggle())) say('Your page is live');
        }}
      >
        {label}
      </button>
      {state.error && (
        <p className="dr-problem" role="alert">
          {state.error}
        </p>
      )}
    </>
  );
}
