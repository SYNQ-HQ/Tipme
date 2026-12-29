// Release rehearsal (PR-010).
import type { PublicDisplaySettings } from './switches.js';

/** `test` copies may run the full release check; `live` copies (real people) only read-only. */
export type ReleaseKind = 'test' | 'live';

export interface ReleaseInfo {
  kind: ReleaseKind;
  version: string;
  deploymentMode: 'production' | 'preview';
  paymentsLive: boolean;
  analytics: boolean;
  /** Which checkout a tip goes through: the release check completes a pretend one only. */
  paymentProvider: 'mock' | 'bachs-sandbox' | 'bachs-live';
  /**
   * TipMe for businesses is switched on (BUSINESS_ENABLED). The web reads it to invite people to
   * create a business on /for-businesses and in the header; off, they see the coming-soon form.
   */
  business: boolean;
  /** The pilot notice and the launch time, set in admin (owner, 14 Nov 2026, #216). */
  display: PublicDisplaySettings;
  /** Business Pro is switched on (the `business_pro` switch, on top of `business`). */
  businessPro: boolean;
  /**
   * Business sign-up (the `business_signup` switch, on top of `business`): the "Get tipped" / "For
   * businesses" fork, a business with no personal page, and the account-menu switcher.
   */
  businessSignup: boolean;
  /** Co-owners and handover (the `business_owners` switch, on top of `business`; Phase E, not built yet). */
  businessOwners: boolean;
  /**
   * Share of tips and a business's own balance (the `business_shares` switch, on top of `business`).
   * Off, the Money section has nothing to act on, so the web leaves it last and drops the bank step.
   */
  businessShares: boolean;
  /**
   * Page Studio is switched on (the `page_studio` switch). The web's preview document
   * (/studio-preview) answers 404 while it is off, like every Studio route.
   */
  pageStudio: boolean;
  /**
   * The poster-style dashboard Home is switched on (the `dashboard_poster` switch). Signed-in
   * people see it only while on; today's Home stays for everyone otherwise.
   */
  dashboardPoster: boolean;
  /**
   * The redesigned dashboard is switched on (the `dashboard_redesign` switch, owner, 24 Dec 2026). Only
   * its rebuilt screens change, never a public page. Older APIs send nothing: read as off.
   */
  dashboardRedesign?: boolean;
  /**
   * The redesigned public pages are switched on (the `public_redesign` switch, 25 Dec 2026). Older
   * APIs send nothing: read as off.
   */
  publicRedesign?: boolean;
  /**
   * The redesigned admin is switched on (the `ops_redesign` switch, 27 Dec 2026). Older APIs send
   * nothing: read as off.
   */
  opsRedesign?: boolean;
  /**
   * Invites to get a tip are switched on (the `tip_invites` switch, 28 Dec 2026). Older APIs send
   * nothing: read as off.
   */
  tipInvites?: boolean;
  /**
   * The live developer API is open (the `developer_api` switch). The web's /embed/<handle> frame
   * (public API step 7) answers 404 while it is off. Older APIs send nothing: read as off.
   */
  developerApi?: boolean;
  /**
   * The Cloudflare Turnstile site key (public) while the `sign_in_bot_check` switch is on and both keys
   * are set; null otherwise, and then no page loads Cloudflare's script. Older APIs send nothing.
   */
  signInCheckSiteKey?: string | null;
}

/** GET /health/backups (PR-011): how old the newest backups are, and the WAL archiver's state. */
export interface BackupHealth {
  /** Base backups and archived WAL are expected; false when switched off on purpose. */
  pointInTime: boolean;
  logical: { ageMinutes: number } | null;
  base: { ageMinutes: number } | null;
  wal: {
    archiving: boolean;
    lastArchivedAgeMinutes: number | null;
    lastFailedAgeMinutes: number | null;
    failedCount: number;
  };
  /** The newest backup retention run (staging's local Postgres); null before the first. */
  retention: {
    lastRunAgeMinutes: number;
    mode: 'dry-run' | 'apply';
    outcome: 'planned' | 'applied' | 'blocked' | 'failed';
    /** Why pruning is blocked, as codes: no file or segment names on this public route. */
    blocked: RetentionBlock[];
    archiveBytes: number;
    candidateBytes: number;
    diskFreePercent: number;
  } | null;
}

export type RetentionBlock =
  | 'backup-running'
  | 'no-verified-backup'
  | 'no-drill'
  | 'wal-gap'
  | 'archive-missing'
  | 'other';

/**
 * GET /health/payments: for the watcher. Public, so it carries no amount, provider or detail.
 * `reserveLow` means the reserve was read and is low, nothing else; `unreadable` means the last
 * read failed. The worker alerts on both (once, then every 6 hours), so a watcher only prints them.
 * `stale` is the one the watcher alarms on, because a stopped worker cannot alert for itself: true
 * when the provider is Bachs live with payments on and nothing was read for over 45 minutes (or
 * ever). `readAt` is when the worker last read the reserve (null before the first read).
 */
export interface PaymentsHealth {
  reserveLow: boolean;
  unreadable: boolean;
  stale: boolean;
  readAt: string | null;
  /**
   * False when this API's live state isn't what the record of switches says: a failed record, or
   * a deploy that failed partway. The watcher raises it. Older APIs send nothing.
   */
  switchRecordMatches?: boolean;
  /**
   * True when the job queue's memory is three quarters full or more: at full it refuses every
   * write. Left out when it can't be read. Never the size. Older APIs send nothing.
   */
  queueMemoryHigh?: boolean;
}
