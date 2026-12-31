'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  NOTIFICATION_PREFS_CHANGED,
  type NotificationPrefsView,
  type NotificationView,
} from '@tipme/contracts';
import { Button } from '@tipme/ui';
import {
  useFirstReadPhase,
  useKeepStreamOpenWhenHidden,
  useLiveEvents,
  useLiveStatus,
} from '@/components/live/live-provider';
import {
  AccountMoveNotice,
  useAccountMove,
} from '@/components/account/account-move';
import {
  RECOVERY_EMAIL_CHANGED,
  recoveryEmailWanted,
} from '@/lib/owner-attention';
import { ownTimerRuns } from '@/lib/own-timer';
import { escapeFor } from '@/lib/escape-for';
import { apiFetch } from '@/lib/session-client';
import {
  createFirstRead,
  FIRST_READ_CAP_MS,
  type FirstRead,
} from '@/lib/first-read';
import {
  createPopupPrefsLoader,
  POPUP_PREFS_UNKNOWN,
  type PopupPrefs,
} from '@/lib/popup-prefs';
import { notificationLink } from '@/lib/notification-link';
import { withArrivals } from '@/lib/notification-list';
import { announce, type AnnouncerState } from '@/lib/tip-announcement';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { NotifRow } from '@/components/dashboard-poster/notifs/notif-row';
import { Notices } from '@/components/dashboard-redesign/notices';
import { AmountText } from '@/components/dashboard-poster/hidden-amount';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { createTipSound, type TipSound } from '@/lib/tip-sound';
import type { RecoveryEmailStatus } from '@tipme/contracts';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const POLL_MS = 10_000;
const TOAST_MS = 8000;
const MINUTE_MS = 60_000;

/**
 * The one loader for the bell's notifications: the unread list, an error and reload(). It reads
 * again on `notifications.changed` (and every live resync or fallback poll); its own 10 s poll runs
 * only where there is no live stream (turned off, or no provider). Notifications first seen after
 * the page opened are handed to `onFresh` once. This is the only place a new tip is announced.
 */
function useNotifications(onFresh: (fresh: NotificationView[]) => void) {
  const [unread, setUnread] = useState<NotificationView[]>([]);
  const [error, setError] = useState<'load' | 'refresh' | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const loaded = useRef(false);
  const fresh = useRef(onFresh);
  useEffect(() => {
    fresh.current = onFresh;
  });

  const first = useRef<FirstRead | null>(null);
  const reload = useCallback(async () => {
    first.current?.started();
    const result = await apiFetch<NotificationView[]>(
      '/v1/me/notifications?unreadOnly=1',
    );
    if (!result.ok) {
      // A failed refresh keeps the last list; the bell itself stays quiet about it.
      setError(loaded.current ? 'refresh' : 'load');
      return;
    }
    loaded.current = true;
    setError(null);
    setUnread(result.data);
    if (seen.current === null) {
      seen.current = new Set(result.data.map((n) => n.id));
      return;
    }
    const unseen = result.data.filter((n) => !seen.current?.has(n.id));
    for (const n of result.data) seen.current.add(n.id);
    if (unseen.length > 0) fresh.current(unseen);
  }, []);

  useLiveEvents(NOTIFICATIONS_CHANGED, reload);
  const status = useLiveStatus();
  const ownPoll = ownTimerRuns(status);
  // One read on load: while the stream connects, its ready resync is the first (first-read.ts).
  useEffect(() => {
    const controller = createFirstRead({
      capMs: FIRST_READ_CAP_MS,
      read: () => void reload(),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (timer) => window.clearTimeout(timer as number),
    });
    first.current = controller;
    return () => controller.dispose();
  }, [reload]);
  const phase = useFirstReadPhase();
  useEffect(() => {
    first.current?.update(phase);
  }, [phase, reload]);
  useEffect(() => {
    if (!ownPoll) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [reload, ownPoll]);
  return { data: unread, setData: setUnread, error, reload };
}

const NOTIFICATIONS_CHANGED = ['notifications.changed'] as const;
const NO_SIGNALS = [] as const;
const ACCOUNT_CHANGED = ['account.changed'] as const;

/**
 * The pop-up switches, read on mount and whenever Settings saves them (same tab). Hidden details
 * and no sound until they have loaded, and if they can't be (popup-prefs.ts).
 */
function usePopupPrefs(): PopupPrefs {
  const [prefs, setPrefs] = useState<PopupPrefs>(POPUP_PREFS_UNKNOWN);
  const [loader] = useState(() =>
    createPopupPrefsLoader({
      read: () =>
        apiFetch<NotificationPrefsView>('/v1/me/notification-preferences'),
      onPrefs: setPrefs,
    }),
  );
  useEffect(() => {
    const read = () => void loader.load();
    read();
    window.addEventListener(NOTIFICATION_PREFS_CHANGED, read);
    return () => window.removeEventListener(NOTIFICATION_PREFS_CHANGED, read);
  }, [loader]);
  // A failed read is tried again on the next ready (or other resync): only then does it ask.
  useLiveEvents(NO_SIGNALS, () => loader.retryIfFailed());
  // Saved on another tab or device (live updates): read them again.
  useLiveEvents(ACCOUNT_CHANGED, () => loader.load(), { resync: false });
  return prefs;
}

/**
 * The bell and the "You got a tip" toast. `variant="poster"` (the poster dashboard's frame) draws
 * the button as the frame's round icon with a dot, and the panel as a sheet; every behaviour is
 * the same, and without it the markup is today's. `variant="redesign"` is the poster's button and
 * sheet with the redesign's own list (notices.tsx), which also says when it is loading or failed.
 */
export function NotificationBell({
  variant,
  tipsTold = false,
}: {
  variant?: 'poster' | 'redesign';
  /** The redesigned dashboard tells a new tip itself (tip-arrivals.tsx): no toast for one here. */
  tipsTold?: boolean;
} = {}) {
  const pathname = usePathname();
  const [needsRecoveryEmail, setNeedsRecoveryEmail] = useState(false);
  // The recovery email changed on another tab or device: its reminder is read again.
  const [accountRound, setAccountRound] = useState(0);
  useLiveEvents(ACCOUNT_CHANGED, async () => setAccountRound((n) => n + 1), {
    resync: false,
  });
  useEffect(() => {
    const refresh = () =>
      void apiFetch<RecoveryEmailStatus>('/v1/me/recovery-email').then(
        (result) =>
          setNeedsRecoveryEmail(result.ok && recoveryEmailWanted(result.data)),
      );
    refresh();
    window.addEventListener(RECOVERY_EMAIL_CHANGED, refresh);
    return () => window.removeEventListener(RECOVERY_EMAIL_CHANGED, refresh);
  }, [pathname, accountRound]);
  // The list as it was read when the bell opened; what arrives after joins it (`all`, below).
  const [listed, setListed] = useState<readonly NotificationView[] | null>(
    null,
  );
  const [listFailed, setListFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const prefs = usePopupPrefs();
  const prefsNow = useRef(prefs);
  useEffect(() => {
    prefsNow.current = prefs;
  });
  const announcer = useRef<AnnouncerState>({ lastAt: null, heldCount: 0 });
  // Made once the page is in a browser; it arms itself on the first click or key press.
  const sound = useRef<TipSound | null>(null);
  useEffect(() => {
    if (typeof Audio === 'function')
      sound.current ??= createTipSound({
        src: '/sounds/new-tip.wav',
        volume: 0.35,
        Audio,
        document,
      });
  }, []);
  // A hidden tab keeps its stream while the sound could play (plan note 3).
  useKeepStreamOpenWhenHidden(
    () => Boolean(sound.current?.armed) && prefsNow.current.tipSound,
  );
  // The poster sheet is a modal dialog: the bell can take focus back only once it has closed.
  const refocus = useRef(false);
  useEffect(() => {
    if (open || !refocus.current) return;
    refocus.current = false;
    button.current?.focus();
  }, [open]);
  const [flushAt, setFlushAt] = useState<number | null>(null);
  const speak = useCallback((fresh: NotificationView[]) => {
    const result = announce(announcer.current, fresh, Date.now(), {
      hideDetails: prefsNow.current.hideTipDetailsInPopups,
    });
    announcer.current = result.state;
    if (result.text) setToast(result.text);
    // Tips held inside the minute are counted out when it ends.
    setFlushAt(
      result.state.heldCount > 0 && result.state.lastAt !== null
        ? result.state.lastAt + MINUTE_MS
        : null,
    );
  }, []);
  const onFresh = useCallback(
    (fresh: NotificationView[]) => {
      speak(tipsTold ? fresh.filter((n) => n.kind !== 'tip') : fresh);
      // Tip notifications are written only for paid tips (notifyTipSucceeded): once per arrival.
      if (fresh.some((n) => n.kind === 'tip'))
        sound.current?.play({
          enabled: prefsNow.current.tipSound,
          isPaidTip: true,
        });
    },
    [speak, tipsTold],
  );
  const { data: unread, setData: setUnread } = useNotifications(onFresh);
  const all = withArrivals(listed, unread);

  // Seen in the open list, so read. Each is sent once an opening: a failed one stays unread.
  const sent = useRef(new Set<string>());
  const markRead = useCallback(
    async (seen: readonly NotificationView[]) => {
      for (const { id } of seen) sent.current.add(id);
      await apiFetch('/v1/me/notifications/read', {
        method: 'POST',
        body: { ids: seen.map(({ id }) => id) },
      });
      // Kept in the list, as new, once they leave the unread ones.
      setListed((now) => withArrivals(now, seen));
      setUnread((now) => now.filter(({ id }) => !sent.current.has(id)));
    },
    [setUnread],
  );
  const loaded = listed !== null;
  useEffect(() => {
    if (!open || !loaded || document.visibilityState !== 'visible') return;
    const arrived = unread.filter(({ id }) => !sent.current.has(id));
    if (arrived.length > 0) void markRead(arrived);
  }, [open, loaded, unread, markRead]);

  useEffect(() => {
    if (flushAt === null) return;
    const timer = setTimeout(
      () => speak([]),
      Math.max(0, flushAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [flushAt, speak]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // Escape closes the open panel and focus goes back to the bell, heard on the document: Safari on
  // a Mac doesn't focus a button that is clicked, so after a click on the bell focus is still on
  // the page and a key handler around the bell never heard it. Only when focus is on the bell's own
  // controls or on the page: Escape in a field, a picker or a dialog elsewhere is theirs.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (!escapeFor(root.current, event)) return;
      refocus.current = true;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    sent.current.clear();
    await readList();
  };
  const readList = async () => {
    setListFailed(false);
    // Not the last open's rows: they were read before the POST and would show the unread tint.
    if (variant) setListed(null);
    const result = await apiFetch<NotificationView[]>('/v1/me/notifications');
    if (result.ok) setListed(result.data);
    else setListFailed(true);
    // The redesign says the list failed: nobody has seen these, so they stay unread.
    if (!result.ok && variant === 'redesign') return;
    if (unread.length > 0) await markRead(unread);
  };

  const moving = Boolean(useAccountMove().first);
  const label = `Notifications, ${unread.length === 0 ? 'none' : unread.length} unread${moving ? ', your account is being moved' : ''}`;
  if (variant) {
    // A followed link closes the sheet at once (it is modal, and the page it leads to is behind
    // it); focus stays with the page that opens, not the bell.
    const leave = () => setOpen(false);
    const hint = needsRecoveryEmail && (
      <p className="dpnt-hint">
        <Link href="/dashboard/settings#recovery" onClick={leave}>
          Add a recovery email
        </Link>{' '}
        so you can get back in if you lose access to your email.
      </p>
    );
    const now = new Date();
    return (
      <div className="bell dpnt" ref={root}>
        <button
          ref={button}
          type="button"
          className="dps-icon dpnt-bell"
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => void toggle()}
        >
          <NavIcon name="bell" />
          {(unread.length > 0 || moving) && (
            <i className="dpnt-dot" aria-hidden="true" />
          )}
        </button>
        {open && (
          <PosterSheet
            open
            title="Notifications"
            className="dpnt-sheet"
            onClose={() => {
              refocus.current = true;
              setOpen(false);
            }}
          >
            <AccountMoveNotice
              redesign={variant === 'redesign'}
              alert={false}
            />
            {variant === 'redesign' ? (
              <Notices
                all={all}
                failed={listFailed}
                needsRecoveryEmail={needsRecoveryEmail}
                now={now.getTime()}
                onRetry={() => void readList()}
                onLeave={leave}
              />
            ) : (
              <>
                {hint}
                {all === null ? null : all.length === 0 ? (
                  <p className="dpnt-empty">Nothing yet.</p>
                ) : (
                  <ul className="dpnt-list">
                    {all.map((n) => (
                      <NotifRow key={n.id} n={n} now={now} onNavigate={leave} />
                    ))}
                  </ul>
                )}
              </>
            )}
          </PosterSheet>
        )}
        <div role="status" className="toast-region">
          {/* The tip announcement's amount follows Hide balance, as the rows do. */}
          {toast && (
            <div className="toast">
              <AmountText text={toast} />
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="bell" ref={root}>
      <Button
        ref={button}
        variant="quiet"
        aria-label={label}
        aria-expanded={open}
        aria-controls="notification-list"
        onClick={() => void toggle()}
      >
        {/* An authored icon; the button's accessible name carries the meaning. */}
        <svg
          className="bell__icon"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15z" />
          <path d="M10 20.5a2 2 0 0 0 4 0" />
        </svg>
        {unread.length > 0 && (
          <span className="bell__count" aria-hidden="true">
            {unread.length}
          </span>
        )}
      </Button>
      {open && (
        // Focusable because a long list scrolls inside it, and keyboards must be able to scroll.
        <div id="notification-list" className="bell__panel" tabIndex={0}>
          <h2>Notifications</h2>
          <AccountMoveNotice alert={false} />
          {needsRecoveryEmail && (
            <p className="tm-hint">
              <Link href="/dashboard/settings#recovery">
                Add a recovery email
              </Link>{' '}
              so you can get back in if you lose access to your email.
            </p>
          )}
          {all === null ? (
            <p>Loading…</p>
          ) : all.length === 0 ? (
            <p>Nothing yet.</p>
          ) : (
            <ul>
              {all.map((n) => {
                const link = notificationLink(
                  n.kind,
                  n.givingOrganisationId,
                  n.businessId,
                );
                return (
                  <li key={n.id}>
                    <strong>{n.title}</strong>
                    <span>{n.body}</span>
                    {link && <Link href={link.href}>{link.label}</Link>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      <div role="status" className="toast-region">
        {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  );
}
