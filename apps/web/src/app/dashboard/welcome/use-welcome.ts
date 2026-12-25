'use client';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { FormEvent } from 'react';
import type { MyProfile, MyStudio, ProfilePatch } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { collectBankSaved } from '@/lib/owner-attention';
import { welcomeBankNext } from '@/lib/welcome-bank-next';
import { takeClaimed } from '@/lib/claim-moment';
import { apiFetch } from '@/lib/session-client';
import { trackOwnPage } from '@/lib/analytics';
import { onReconnect, sendWithOneRetry } from '@/lib/connection';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { useSiteHost } from '@/lib/site-host';
import { studioEntry } from '../studio/studio-editor-model';

export const NAME_MISSING = 'Add the name people know you by.';
export const LIVE_FAILED =
  'We couldn’t put your page online. You can try again, or do it later in Settings.';

export type WelcomeStep = 'hello' | 'about' | 'bio' | 'live' | 'done';
const setupSteps = ['about', 'bio', 'live'] as const;

export const initialsFor = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

/**
 * "What best describes you?" (templates design 2026-11-28 §10.2; ruling P-6): offered on the done
 * screen only where Page Studio opens, from the same answer that opens it (`GET /v1/me/studio`,
 * 404 while the `page_studio` switch is off). Null otherwise, and the done screen is as it was.
 */
function useTemplateOffer(): { plan: 'free' | 'pro' } | null {
  const [offer, setOffer] = useState<{ plan: 'free' | 'pro' } | null>(null);
  useEffect(() => {
    let current = true;
    void apiFetch<MyStudio>('/v1/me/studio').then((result) => {
      if (
        current &&
        result.ok &&
        studioEntry({ status: result.status, access: result.data.access }) ===
          'edit'
      )
        setOffer({ plan: result.data.plan });
    });
    return () => {
      current = false;
    };
  }, []);
  return offer;
}

/**
 * The welcome's steps, shared by today's view (welcome-view.tsx) and the poster one (account entry
 * board A6–A7, behind the dashboard_poster switch). Moved out of WelcomeView unchanged: the same
 * claim moment marker, saves, retries, go-live request, copy and focus moves.
 */
export function useWelcome() {
  const id = useId();
  const host = useSiteHost();
  // The shell reads the collect status on Home and here (shouldReadCollect): one read, shared.
  const {
    profile,
    setProfile,
    attention,
    collect,
    collectKnown,
    collectFailed,
  } = useRecipient();
  const [step, setStep] = useState<WelcomeStep>('hello');
  const [name, setName] = useState(
    profile.displayName === profile.handle ? '' : profile.displayName,
  );
  const [role, setRole] = useState(profile.role ?? '');
  const [bio, setBio] = useState(profile.bio ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const offer = useTemplateOffer();
  const [skipped, setSkipped] = useState(false);
  // The main action of the done screen (the bank account when it is next, else the dashboard).
  const dashboardLink = useRef<HTMLAnchorElement>(null);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (step !== 'done' || collectKnown) return;
    const timer = setTimeout(() => setGaveUp(true), 2500);
    return () => clearTimeout(timer);
  }, [step, collectKnown]);
  // The claim moment plays over the hello step once, when the claim just left its marker. The
  // ref keeps a second effect run (React's development double-run) from reading it again.
  const [moment, setMoment] = useState(false);
  const took = useRef(false);
  const celebrated = useRef(false);
  useLayoutEffect(() => {
    if (took.current) return;
    took.current = true;
    if (takeClaimed(profile.handle)) {
      celebrated.current = true;
      // Before paint, so the hello step never flashes ahead of the moment.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMoment(true);
    }
  }, [profile.handle]);
  const endMoment = useCallback(() => setMoment(false), []);
  // Hand-over: focus goes to the hello heading.
  useEffect(() => {
    if (!moment && celebrated.current) heading.current?.focus();
  }, [moment]);

  // Each step change moves focus to its heading so screen readers hear where they are.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [step]);

  // A save tapped offline goes when the connection is back (states plan, Task 16). Moving to
  // another step, or leaving, cancels it.
  const armed = useRef<(() => void) | null>(null);
  const disarm = () => {
    armed.current?.();
    armed.current = null;
  };
  useEffect(() => disarm, []);
  const whenOnline = (run: () => void) => {
    disarm();
    armed.current = onReconnect(window, () => {
      armed.current = null;
      run();
    });
  };

  const go = (next: WelcomeStep) => {
    disarm();
    setError('');
    setStep(next);
  };

  const save = async (patch: ProfilePatch, next: WelcomeStep) => {
    disarm();
    if (!navigator.onLine) {
      setError('We couldn’t save that. Check your connection and try again.');
      whenOnline(() => void save(patch, next));
      return;
    }
    setBusy(true);
    setError('');
    // The same PATCH twice leaves the same profile, so a dropped one is tried once more, quietly.
    const { result } = await sendWithOneRetry('welcome-profile', () =>
      apiFetch<MyProfile>('/v1/me/profile', { method: 'PATCH', body: patch }),
    );
    setBusy(false);
    if (!result.ok) {
      setError(
        result.fields?.includes('displayName')
          ? NAME_MISSING
          : result.code === 'NETWORK'
            ? CONNECTION_COPY.welcomeDropped
            : CONNECTION_COPY.ourSide,
      );
      return;
    }
    setProfile(result.data);
    go(next);
  };

  const saveAbout = (event: FormEvent) => {
    event.preventDefault();
    void save(
      { displayName: name.trim() || profile.handle, role: role.trim() || null },
      'bio',
    );
  };

  const saveBio = (event: FormEvent) => {
    event.preventDefault();
    void save({ bio: bio.trim() || null }, 'live');
  };

  const goLive = async () => {
    disarm();
    if (!navigator.onLine) {
      setError(LIVE_FAILED);
      whenOnline(() => void goLive());
      return;
    }
    setBusy(true);
    setError('');
    const { result } = await sendWithOneRetry('welcome-live', () =>
      apiFetch<MyProfile>('/v1/me/page/state', {
        method: 'PUT',
        body: { state: 'live' },
      }),
    );
    setBusy(false);
    if (!result.ok) {
      setError(LIVE_FAILED);
      return;
    }
    setProfile(result.data);
    go('done');
  };

  /**
   * The redesigned welcome's one form (25 Dec 2026): everything on it saved together, then the page
   * put online if asked. The same requests, retry and wait for the connection as the steps above.
   */
  const finish = async (putLive: boolean) => {
    disarm();
    if (putLive && !name.trim()) {
      setError(NAME_MISSING);
      document.getElementById(`${id}-name`)?.focus();
      return;
    }
    if (!navigator.onLine) {
      setError('We couldn’t save that. Check your connection and try again.');
      whenOnline(() => void finish(putLive));
      return;
    }
    setBusy(true);
    setError('');
    const { result } = await sendWithOneRetry('welcome-profile', () =>
      apiFetch<MyProfile>('/v1/me/profile', {
        method: 'PATCH',
        body: {
          displayName: name.trim() || profile.handle,
          role: role.trim() || null,
          bio: bio.trim() || null,
        },
      }),
    );
    if (!result.ok) {
      setBusy(false);
      setError(
        result.fields?.includes('displayName')
          ? NAME_MISSING
          : result.code === 'NETWORK'
            ? 'That didn’t save. The connection dropped. Try again.'
            : CONNECTION_COPY.ourSide,
      );
      return;
    }
    setProfile(result.data);
    if (putLive) await goLive();
    else {
      setBusy(false);
      go('done');
    }
  };

  const link = host ? `${host}/@${profile.handle}` : `/@${profile.handle}`;
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(
        `${location.origin}/@${profile.handle}`,
      );
      setCopied('Link copied.');
      trackOwnPage('recipient_shared_link', {
        handle: profile.handle,
        surface: 'dashboard',
      });
    } catch {
      setCopied(
        'Copy is unavailable here. You can copy it from the address above.',
      );
    }
  };

  const firstName = (
    profile.displayName === profile.handle ? '' : profile.displayName
  ).split(/\s+/)[0];
  const position = setupSteps.indexOf(step as (typeof setupSteps)[number]);
  const live = profile.pageState === 'live';

  return {
    id,
    host,
    profile,
    step,
    name,
    setName,
    role,
    setRole,
    bio,
    setBio,
    busy,
    error,
    copied,
    heading,
    offer,
    skipped,
    setSkipped,
    dashboardLink,
    moment,
    endMoment,
    go,
    saveAbout,
    saveBio,
    goLive,
    finish,
    link,
    copyLink,
    firstName,
    position,
    live,
    // You collect with no bank saved: the next step is the bank account (audit #4).
    // You collect sign-ups paused (owner, 18 Dec 2026): a live page can't take tips yet.
    // Null until the payment status is read (m3): the live line waits for it.
    tipsStartSoon:
      attention === null
        ? null
        : attention.some((item) => item.id === 'tips_start_soon'),
    bankNext: welcomeBankNext(
      collectKnown && collect !== null && !collectBankSaved(collect),
    ),
    // The done screen draws its actions once the collect read answered (or it failed, or after a moment if it
    // never answers), so the main action never swaps under a finger.
    actionsReady: collectKnown || collectFailed || gaveUp,
  };
}
