import {
  applyDecorators,
  HttpException,
  Inject,
  Injectable,
  SetMetadata,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import { Reflector } from '@nestjs/core';
import type { Logger } from '@tipme/observability';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { REDIS } from '../infra/infra.module.js';
import { LOGGER } from '../tokens.js';

type RateLimitedRoute =
  | 'quotes'
  | 'intents'
  | 'auth_code'
  | 'auth_sign_in_code'
  | 'auth_verify'
  | 'handles'
  | 'analytics'
  | 'reports'
  | 'unsubscribe'
  | 'avatars'
  | 'ops_code'
  | 'ops_request'
  | 'ops_read'
  | 'cover_designs'
  | 'studio_drafts'
  | 'qr_art'
  | 'qr_thumb'
  | 'bank_resolve'
  | 'bank_read'
  | 'bank_list'
  | 'live_connect'
  | 'live_connect_user'
  | 'tip_live_connect'
  | 'tip_payment'
  | 'gift_payment'
  | 'business_public'
  | 'business_note'
  | 'business_apply'
  | 'giving_apply'
  | 'giving_document_read'
  | 'giving_reports'
  | 'business_report'
  | 'business_report_files'
  | 'report_links'
  | 'report_link_files'
  | 'photo_png'
  | 'changelog_ingest'
  | 'username_claims'
  | 'plan_fees'
  | 'changelog_feed'
  | 'referrals'
  | 'referral_pending'
  | 'referral_config'
  | 'referral_visits'
  | 'referral_me'
  | 'referral_marks'
  | 'dashboard_preview'
  | 'dashboard_trial'
  | 'test_checkouts'
  | 'hosted_checkouts'
  | 'developer_keys'
  | 'developer_test_events'
  | 'oauth_authorize'
  | 'developer_apps'
  | 'withdrawal_pin'
  | 'store_purchase'
  | 'phone_alerts'
  | 'tip_invites_read'
  | 'tip_invites_make'
  | 'tip_invites_act'
  | 'tip_invite_joins'
  | 'tip_invite_email';

// Looking up a bank account reveals a stranger's name, so one person gets few, on any address.
const BANK_RESOLVES_PER_USER_PER_DAY = 10;
const DAY_MS = 86_400_000;
// The developer dashboard (step 6a), per signed-in person.
const DEVELOPER_KEYS_PER_USER_PER_HOUR = 30;
// "Send a test event" and Resend share this bucket (the name predates Resend joining it).
const DEVELOPER_TEST_EVENTS_PER_USER_PER_MIN = 10;
// TipMe's hosted page for public API live checkouts (step 3), read per address, as the pretend page.
// Its Pay counts as an intent ('intents'), as the tip page's does.
const HOSTED_CHECKOUTS_PER_MIN = 30;
// Each asks Apple or Google something. A phone sends one per purchase, or a few when restoring.
const STORE_PURCHASES_PER_USER_PER_MIN = 10;
// The app names its phone each time it opens, and once a switch tapped in Settings.
const PHONE_ALERTS_PER_USER_PER_MIN = 30;
// Live stream connects per signed-in person per minute: a tab reconnecting with backoff uses few.
const LIVE_CONNECTS_PER_USER_PER_MIN = 30;
// A receipt's stream connects per tip (addendum §3.6): a supporter's tabs reconnecting use few in
// 15 minutes; past them the receipt polls as it does with live updates off.
const TIP_LIVE_CONNECTS_PER_WINDOW = 10;
const TIP_LIVE_CONNECT_WINDOW_MS = 900_000;
// Withdrawals sent with a PIN (ADR-0017), per signed-in person: each may cost one slow hash. Wrong
// tries stop at five in the database; this only keeps a script from loading the server.
const WITHDRAWAL_PINS_PER_USER_PER_MIN = 20;
// TipMe's own payment page, per tip: each read or opening may ask the payment partner once. A page
// reads on load and opens once, so 30 a minute is far past real use.
const TIP_PAYMENT_PER_MIN = 30;
// Applying for a business (PR B1), per signed-in person: each one opens an issue for TipMe staff.
// A real owner applies once or twice; a script filling the staff inbox stops here.
const BUSINESS_APPLICATIONS_PER_USER_PER_HOUR = 10;
// Registering a Giving organisation (Task 3), per signed-in person, for the same reason.
const GIVING_REGISTRATIONS_PER_USER_PER_HOUR = 10;
// An owner's own saved documents, read back as previews (final review, 10 Dec), per signed-in
// person: each page load reads a few, so 120 an hour is far past real use and still stops a script.
const GIVING_DOCUMENT_READS_PER_USER_PER_HOUR = 120;
// Giving reports and the gifts file (audit fix, 28 Dec 2026), per signed-in person: each is read and
// drawn on demand. Every kind for several branches in one sitting fits; a script stops here.
const GIVING_REPORTS_PER_USER_PER_HOUR = 60;
// Business Pro's reports as files, per signed-in person, for the same reason.
const BUSINESS_REPORT_FILES_PER_USER_PER_HOUR = 60;
// An accountant's link (ADR-0028), per address, as they have no account: reading it, and its files,
// which are drawn on demand. An office doing the books of many businesses shares one address.
const REPORT_LINKS_PER_MIN = 120;
const REPORT_LINK_FILES_PER_HOUR = 120;
// Reporting a business you work at, per signed-in person: each one opens an issue for TipMe staff.
const BUSINESS_REPORTS_PER_USER_PER_HOUR = 10;
// A page photo redrawn as PNG for share cards, per address per minute. The website asks for them all
// from one address, so this is large.
const PHOTO_PNGS_PER_MIN = 600;
// A referral link's device marks per address per day (spec §5): a BRM's drive on one carrier
// address needs far more than a household's 20 (owner, 9 Dec: 500), and a script inventing devices
// to pre-claim referrals still stops here.
const REFERRAL_MARKS_PER_IP_PER_DAY = 500;
// The sign-up form's code check, per address per minute. It answers whether a code exists, a
// guessing oracle, and is called only when someone types a code, so it stays small.
const REFERRAL_ROUTE_LIMIT_PER_MIN = 120;
// The sign-up form's remembered-code read, per address per minute. It returns only the caller's own
// code (cookie, then device mark), so it reveals nothing about other codes. The web calls it every
// time a sign-up form opens, so a drive on one carrier address (carrier-grade NAT) can pass 120 a
// minute; it gets the visits' larger allowance.
const REFERRAL_PENDING_PER_MIN = 600;
// Opening a referral link, per address per minute. Mobile carriers in Nigeria put many people
// behind one address (carrier-grade NAT), as a venue's wifi does, so a BRM's link opened by a
// WhatsApp group or a room arrives from one address. The visit (or the link itself when the visit
// failed) is one call per person and the moment the referral is kept, so it gets more than pending
// and check. A code is 7 of 31 characters (about 2.75e10 codes): 600 guesses a minute from one
// address find about 3 live codes a day per 100,000 live, and a found code names nobody.
const REFERRAL_VISITS_PER_MIN = 600;
// The referrals switch read (a yes/no, no code): every dashboard load and sign-in form makes one.
const REFERRAL_CONFIG_PER_MIN = 600;
// A person's own referrals page, per signed-in person: each read advances their referrals' stages.
const REFERRAL_ME_PER_USER_PER_MIN = 60;
// CI's signed changelog calls, per address per minute: a deploy makes two, a merge one.
const CHANGELOG_INGEST_PER_MIN = 60;
/**
 * An IPv6 /48's sign-in code allowance, as a multiple of one address's (RATE_LIMIT_SIGN_IN_CODES_PER_HOUR).
 * A carrier may put many customers in one /48: if they report being refused codes, this ratio is the
 * lever to raise.
 */
const SIGN_IN_CODE_WIDE_RATIO = 10;

// Invites to get a tip (28 Dec 2026), per address, which is counted by a keyed hash and never as it is.
// A browser can drop the ten-waiting limit by clearing its cookies; this is what stops it then. Carriers
// put many people behind one address, so reading (a link sent to a group) gets far more than making.
const TIP_INVITE_READS_PER_MIN = 300;
const TIP_INVITES_MADE_PER_HOUR = 40;
const TIP_INVITE_ACTS_PER_HOUR = 200;
// Per account and per email address left, a day: using an invite may send its supporter one email, so
// nobody can turn a page and a pile of their own invites into a stream of mail to someone else.
const TIP_INVITE_JOINS_PER_USER_PER_DAY = 10;
const TIP_INVITE_EMAILS_PER_ADDRESS_PER_DAY = 10;

type LimitedRequest = Request & { auth?: { userId: string } };

/**
 * Who a request counts against: an IPv4 address (IPv4-mapped IPv6 unwrapped), or an IPv6 /64,
 * since one phone or household rotates through addresses inside a single /64.
 */
export function rateLimitSubject(ip: string | undefined): string {
  if (!ip) return 'unknown';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped && isIPv4(mapped)) return mapped;
  if (isIPv4(ip)) return ip;
  if (!isIPv6(ip)) return 'unknown';
  return ipv6Prefix(ip, 4, 64);
}

/**
 * The wider network an IPv6 client is in, a /48 (a site's usual allocation, holding 65,536 /64s),
 * for sign-in codes; null for IPv4 (and IPv4-mapped), which has no wider subject.
 */
export function rateLimitWideSubject(ip: string | undefined): string | null {
  if (!ip || /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip) || !isIPv6(ip))
    return null;
  return ipv6Prefix(ip, 3, 48);
}

/** The first `groups` groups of an IPv6 address, written short, as `<groups>::/<bits>`. */
function ipv6Prefix(ip: string, groups: number, bits: number): string {
  const [head = '', tail = ''] = ip.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = ip.includes('::') && tail ? tail.split(':') : [];
  const all = [
    ...headParts,
    ...Array<string>(8 - headParts.length - tailParts.length).fill('0'),
    ...tailParts,
  ];
  return `${all
    .slice(0, groups)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':')}::/${bits}`;
}
export const RATE_LIMIT_ROUTE = 'tipme:rate-limit-route';

export class RateLimitedException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    super('RATE_LIMITED', 429);
  }
}

/**
 * Fixed window per client IP in Redis (per signed-in person for bank routes). Fails open when Redis
 * errors, because availability matters more than throttling, and the failure is logged. The one
 * exception is bank_resolve: an unmetered lookup can map strangers' accounts to names, so it stops.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const route = this.reflector.get<RateLimitedRoute | undefined>(
      RATE_LIMIT_ROUTE,
      context.getHandler(),
    );
    if (!route) return true;
    const request = context.switchToHttp().getRequest<LimitedRequest>();
    const ip = rateLimitSubject(request.ip);
    const userId = request.auth?.userId ?? 'anonymous';
    if (route === 'bank_read')
      return this.count(route, `user:${userId}`, {
        limit: this.config.RATE_LIMIT_BANK_READ_PER_MIN,
        windowMs: 60_000,
      });
    // The bank list, per person and apart from bank_read: it is served from a cache, so reading it
    // must never use up the reads that can reach the payment partner (18 Dec 2026).
    if (route === 'bank_list')
      return this.count(route, `user:${userId}`, {
        limit: this.config.RATE_LIMIT_BANK_LIST_PER_MIN,
        windowMs: 60_000,
      });
    if (route === 'live_connect_user')
      return this.count(route, `user:${userId}`, {
        limit: LIVE_CONNECTS_PER_USER_PER_MIN,
        windowMs: 60_000,
      });
    // Counted by their routes themselves, per tip and only once its token checked out.
    if (
      route === 'tip_live_connect' ||
      route === 'tip_payment' ||
      route === 'gift_payment' ||
      // Counted by consumeForPerson, only for a withdrawal that carries a PIN.
      route === 'withdrawal_pin' ||
      // Counted by consumeForPerson, only where there is a store to ask.
      route === 'store_purchase' ||
      route === 'phone_alerts' ||
      // Counted by consumePhotoPng, only for the redrawn kind.
      route === 'photo_png' ||
      // Counted by consumeTipInvite.
      route === 'tip_invite_joins' ||
      route === 'tip_invite_email'
    )
      return true;
    if (route === 'business_apply')
      return this.count(route, `user:${userId}`, {
        limit: BUSINESS_APPLICATIONS_PER_USER_PER_HOUR,
        windowMs: 3_600_000,
      });
    if (route === 'giving_apply')
      return this.count(route, `user:${userId}`, {
        limit: GIVING_REGISTRATIONS_PER_USER_PER_HOUR,
        windowMs: 3_600_000,
      });
    // Sign-in codes: per address, and an IPv6 client's /48 as well at SIGN_IN_CODE_WIDE_RATIO times
    // that, so a holder of many /64s still stops. The /64 is counted first and the /48 only when the
    // /64 passed, so one /64's refused requests never use up its neighbours' allowance.
    if (route === 'auth_sign_in_code') {
      const limit = this.config.RATE_LIMIT_SIGN_IN_CODES_PER_HOUR;
      await this.count(route, ip, { limit, windowMs: 3_600_000 });
      const wide = rateLimitWideSubject(request.ip);
      if (wide)
        await this.count(route, wide, {
          limit: limit * SIGN_IN_CODE_WIDE_RATIO,
          windowMs: 3_600_000,
        });
      return true;
    }
    if (route === 'bank_resolve') {
      await this.count(route, ip, {
        limit: this.config.RATE_LIMIT_BANK_RESOLVE_PER_HOUR,
        windowMs: 3_600_000,
      });
      return this.count(route, `user:${userId}`, {
        limit: BANK_RESOLVES_PER_USER_PER_DAY,
        windowMs: DAY_MS,
      });
    }
    // Sign-in codes are limited per hour; everything else per minute.
    const window = {
      quotes: {
        limit: this.config.RATE_LIMIT_QUOTES_PER_MIN,
        windowMs: 60_000,
      },
      intents: {
        limit: this.config.RATE_LIMIT_INTENTS_PER_MIN,
        windowMs: 60_000,
      },
      handles: {
        limit: this.config.RATE_LIMIT_HANDLES_PER_MIN,
        windowMs: 60_000,
      },
      analytics: {
        limit: this.config.RATE_LIMIT_ANALYTICS_PER_MIN,
        windowMs: 60_000,
      },
      // Live stream connects, per address and before the session check, so unauthenticated
      // connects count too. The per-person limit is consumeForPerson('live_connect_user').
      live_connect: {
        limit: this.config.RATE_LIMIT_LIVE_CONNECT_PER_MIN,
        windowMs: 60_000,
      },
      // TipMe for businesses: a location page's search (roster scraping is the threat).
      business_public: {
        limit: this.config.RATE_LIMIT_BUSINESS_PUBLIC_PER_MIN,
        windowMs: 60_000,
      },
      // A supporter's note after paying: one per tip, so a few an hour is plenty.
      business_note: {
        limit: this.config.RATE_LIMIT_BUSINESS_NOTE_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Claim links (handover): previews and claims share one allowance per address.
      username_claims: {
        limit: this.config.RATE_LIMIT_USERNAME_CLAIMS_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Reporting a page (PR-013): a few an hour from one address is plenty for a real visitor.
      reports: {
        limit: this.config.RATE_LIMIT_REPORTS_PER_HOUR,
        windowMs: 3_600_000,
      },
      // One-click unsubscribe: mail providers post from shared addresses, so this is generous;
      // the signed token is what stops abuse.
      unsubscribe: {
        limit: this.config.RATE_LIMIT_UNSUBSCRIBE_PER_MIN,
        windowMs: 60_000,
      },
      // Page Studio saves, publishes and discards: the editor saves as the person works
      // (debounced). 60 a minute by default: generous for a person, and it still stops a script.
      studio_drafts: {
        limit: this.config.RATE_LIMIT_STUDIO_DRAFTS_PER_MIN,
        windowMs: 60_000,
      },
      // Photo and cover uploads (PR-013): each one is a full decode and re-encode.
      avatars: {
        limit: this.config.RATE_LIMIT_AVATARS_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Per person, not per address: staff re-enter a code about every 5 minutes while working.
      ops_code: {
        limit: this.config.RATE_LIMIT_OPS_CODE_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Per person: each ask can mail everyone who could decide it.
      ops_request: {
        limit: this.config.RATE_LIMIT_OPS_REQUEST_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Per person, apart from ops_request: a session of reads (each a few queries) must never use
      // up the asks the same person needs. High enough for any person; it still stops a script.
      ops_read: {
        limit: this.config.RATE_LIMIT_OPS_READ_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Each change writes and asks the web app to refresh the page. Generous and per address:
      // mobile carriers share addresses, and saving is a deliberate step, not browsing.
      cover_designs: {
        limit: this.config.RATE_LIMIT_COVER_DESIGNS_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Each QR design is drawn on demand; the studio asks for a thumbnail of every design.
      qr_art: {
        limit: this.config.RATE_LIMIT_QR_ART_PER_HOUR,
        windowMs: 3_600_000,
      },
      // The list pictures count against the signed-in person, not the address, so a shop's wifi
      // or a carrier's shared address never runs out, and browsing never costs a print.
      qr_thumb: {
        limit: this.config.RATE_LIMIT_QR_THUMBS_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Per person, as qr_thumb: carriers put many people behind one address.
      giving_document_read: {
        limit: GIVING_DOCUMENT_READS_PER_USER_PER_HOUR,
        windowMs: 3_600_000,
      },
      giving_reports: {
        limit: GIVING_REPORTS_PER_USER_PER_HOUR,
        windowMs: 3_600_000,
      },
      business_report: {
        limit: BUSINESS_REPORTS_PER_USER_PER_HOUR,
        windowMs: 3_600_000,
      },
      business_report_files: {
        limit: BUSINESS_REPORT_FILES_PER_USER_PER_HOUR,
        windowMs: 3_600_000,
      },
      report_links: { limit: REPORT_LINKS_PER_MIN, windowMs: 60_000 },
      report_link_files: {
        limit: REPORT_LINK_FILES_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Counted before the signature check, so a flood of unsigned calls stops here too.
      changelog_ingest: {
        limit: CHANGELOG_INGEST_PER_MIN,
        windowMs: 60_000,
      },
      // The public fee rates: the web app reads them for copy (cached a minute), so a real visitor
      // never asks often; a fixed allowance that still stops a script.
      plan_fees: { limit: 120, windowMs: 60_000 },
      // Public API step 13: the developer What's new feed, read by the docs build and the hourly
      // docs check (cached 5 minutes); the same allowance as the fee rates.
      changelog_feed: { limit: 120, windowMs: 60_000 },
      // The new dashboard's preview check (owner, 13 Dec 2026): the web server asks it, only for a
      // request carrying a preview cookie, so it is sized for that one address; still a cap on a
      // replayed ticket.
      dashboard_preview: {
        limit: this.config.RATE_LIMIT_DASHBOARD_PREVIEW_PER_MIN,
        windowMs: 60_000,
      },
      // The redesigned dashboard's trial check (25 Dec 2026): asked the same way, counted apart. A ticket
      // that isn't sealed by the API is refused before any database read.
      dashboard_trial: {
        limit: this.config.RATE_LIMIT_DASHBOARD_TRIAL_PER_MIN,
        windowMs: 60_000,
      },
      // The pretend pay page for public API test checkouts (RATE_LIMIT_TEST_CHECKOUTS_PER_MIN).
      test_checkouts: {
        limit: this.config.RATE_LIMIT_TEST_CHECKOUTS_PER_MIN,
        windowMs: 60_000,
      },
      hosted_checkouts: { limit: HOSTED_CHECKOUTS_PER_MIN, windowMs: 60_000 },
      // The developer dashboard (step 6a), per signed-in person: making or rolling keys
      // (`developer_keys`), and "Send a test event" together with Resend of any delivery
      // (`developer_test_events`: both make TipMe's worker call the endpoint). A real developer makes
      // a handful; a script making keys, pings or resends stops here.
      developer_keys: {
        limit: DEVELOPER_KEYS_PER_USER_PER_HOUR,
        windowMs: 3_600_000,
      },
      developer_test_events: {
        limit: DEVELOPER_TEST_EVENTS_PER_USER_PER_MIN,
        windowMs: 60_000,
      },
      // Step 8: the consent screen's check and decide, per address; app, connection and review
      // writes per signed-in person.
      oauth_authorize: { limit: 60, windowMs: 60_000 },
      developer_apps: { limit: 60, windowMs: 3_600_000 },
      // The referral routes, per address (see REFERRAL_ROUTE_LIMIT_PER_MIN): the code check here,
      // the remembered-code read, the switch read and the visit apart. The counter key lives only in Redis and expires with
      // its window; the address is kept with no referral record.
      referrals: { limit: REFERRAL_ROUTE_LIMIT_PER_MIN, windowMs: 60_000 },
      referral_pending: { limit: REFERRAL_PENDING_PER_MIN, windowMs: 60_000 },
      referral_config: { limit: REFERRAL_CONFIG_PER_MIN, windowMs: 60_000 },
      referral_visits: { limit: REFERRAL_VISITS_PER_MIN, windowMs: 60_000 },
      // Per signed-in person (the session guard runs first), so a busy shared address never hides it.
      referral_me: { limit: REFERRAL_ME_PER_USER_PER_MIN, windowMs: 60_000 },
      // Counted by consumeDeviceMark below, never as a route bucket.
      referral_marks: {
        limit: REFERRAL_MARKS_PER_IP_PER_DAY,
        windowMs: DAY_MS,
      },
      tip_invites_read: { limit: TIP_INVITE_READS_PER_MIN, windowMs: 60_000 },
      tip_invites_make: {
        limit: TIP_INVITES_MADE_PER_HOUR,
        windowMs: 3_600_000,
      },
      tip_invites_act: { limit: TIP_INVITE_ACTS_PER_HOUR, windowMs: 3_600_000 },
      auth_code: {
        limit: this.config.RATE_LIMIT_AUTH_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Counted above, with the /48.
      auth_sign_in_code: {
        limit: this.config.RATE_LIMIT_SIGN_IN_CODES_PER_HOUR,
        windowMs: 3_600_000,
      },
      // Verifying is limited more loosely: guessing one number is stopped by its own lockout.
      auth_verify: {
        limit: this.config.RATE_LIMIT_AUTH_PER_HOUR * 3,
        windowMs: 3_600_000,
      },
    }[route];
    // Counted per signed-in person: see ops_code, ops_request, ops_read, qr_thumb,
    // giving_document_read, giving_reports, business_report(_files), referral_me and the developer routes.
    const subject =
      (route === 'ops_code' ||
        route === 'ops_request' ||
        route === 'ops_read' ||
        route === 'qr_thumb' ||
        route === 'giving_document_read' ||
        route === 'giving_reports' ||
        route === 'business_report' ||
        route === 'business_report_files' ||
        route === 'referral_me' ||
        route === 'developer_keys' ||
        route === 'developer_test_events' ||
        route === 'developer_apps') &&
      request.auth
        ? `user:${request.auth.userId}`
        : route.startsWith('tip_invites_')
          ? this.hashed(ip)
          : ip;
    return this.count(route, subject, window);
  }

  /**
   * For a route where only some requests count, or that counts per person only once signed in:
   * `ops_request` (per hour), `live_connect_user`, `withdrawal_pin`, `store_purchase` and `phone_alerts` (per minute). All fail open,
   * as count() does.
   */
  async consumeForPerson(
    route:
      | 'ops_request'
      | 'live_connect_user'
      | 'withdrawal_pin'
      | 'store_purchase'
      | 'phone_alerts',
    userId: string,
  ): Promise<void> {
    const window = {
      ops_request: {
        limit: this.config.RATE_LIMIT_OPS_REQUEST_PER_HOUR,
        windowMs: 3_600_000,
      },
      live_connect_user: {
        limit: LIVE_CONNECTS_PER_USER_PER_MIN,
        windowMs: 60_000,
      },
      withdrawal_pin: {
        limit: WITHDRAWAL_PINS_PER_USER_PER_MIN,
        windowMs: 60_000,
      },
      store_purchase: {
        limit: STORE_PURCHASES_PER_USER_PER_MIN,
        windowMs: 60_000,
      },
      phone_alerts: {
        limit: PHONE_ALERTS_PER_USER_PER_MIN,
        windowMs: 60_000,
      },
    }[route];
    await this.count(route, `user:${userId}`, window);
  }

  /** An address (network or email) as a counter's key: a keyed hash, so Redis never holds it. */
  private hashed(value: string): string {
    return `h:${createHmac('sha256', this.config.AUTH_CODE_SECRET)
      .update(`rate-limit:${value}`)
      .digest('base64url')}`;
  }

  /** Using an invite, per account, and leaving an email on one, per address left. Fail open. */
  async consumeTipInvite(
    route: 'tip_invite_joins' | 'tip_invite_email',
    subject: string,
  ): Promise<void> {
    await this.count(route, this.hashed(subject.trim().toLowerCase()), {
      limit:
        route === 'tip_invite_joins'
          ? TIP_INVITE_JOINS_PER_USER_PER_DAY
          : TIP_INVITE_EMAILS_PER_ADDRESS_PER_DAY,
      windowMs: DAY_MS,
    });
  }

  /**
   * One device mark from this address today (spec §5): true while under 500, false past it, so the
   * caller skips recording the mark and still answers as normal. Redis only; the address is never
   * stored. Fails CLOSED when Redis errors (false): the mark is skipped, the visit goes on.
   */
  async consumeDeviceMark(ip: string | undefined): Promise<boolean> {
    try {
      return await this.count('referral_marks', rateLimitSubject(ip), {
        limit: REFERRAL_MARKS_PER_IP_PER_DAY,
        windowMs: DAY_MS,
      });
    } catch (error) {
      if (error instanceof RateLimitedException) return false;
      throw error;
    }
  }

  /**
   * One referral link click from this address this minute, from the visits' allowance: false past
   * the limit, so the link still redirects but sets no cookie, and never answers 429 (spec §4).
   * Fails open, as count() does.
   */
  async consumeReferralLink(ip: string | undefined): Promise<boolean> {
    try {
      return await this.count('referral_visits', rateLimitSubject(ip), {
        limit: REFERRAL_VISITS_PER_MIN,
        windowMs: 60_000,
      });
    } catch (error) {
      if (error instanceof RateLimitedException) return false;
      throw error;
    }
  }

  /** A photo about to be redrawn as PNG, for this address. Fails open, as count() does. */
  async consumePhotoPng(ip: string | undefined): Promise<void> {
    await this.count('photo_png', rateLimitSubject(ip), {
      limit: PHOTO_PNGS_PER_MIN,
      windowMs: 60_000,
    });
  }

  /**
   * A receipt's stream connect, counted per tip after its status token checked out (so only a
   * token holder can use up a tip's allowance). Fails open, as count() does (threat model X5).
   */
  async consumeForTip(tipId: string): Promise<void> {
    await this.count('tip_live_connect', `tip:${tipId}`, {
      limit: TIP_LIVE_CONNECTS_PER_WINDOW,
      windowMs: TIP_LIVE_CONNECT_WINDOW_MS,
    });
  }

  /** Reading or opening a tip's payment, counted as consumeForTip counts a stream connect. */
  async consumeTipPayment(tipId: string): Promise<void> {
    await this.count('tip_payment', `tip:${tipId}`, {
      limit: TIP_PAYMENT_PER_MIN,
      windowMs: 60_000,
    });
  }

  /** The same for a gift's payment, counted apart. */
  async consumeGiftPayment(giftId: string): Promise<void> {
    await this.count('gift_payment', `gift:${giftId}`, {
      limit: TIP_PAYMENT_PER_MIN,
      windowMs: 60_000,
    });
  }

  private async count(
    route: RateLimitedRoute,
    subject: string,
    { limit, windowMs }: { limit: number; windowMs: number },
  ): Promise<boolean> {
    const now = Date.now();
    const key = `rl:${this.config.QUEUE_PREFIX}:${route}:${subject}:${Math.floor(now / windowMs)}`;
    let count: number;
    try {
      const results = await this.redis
        .multi()
        .incr(key)
        .expire(key, windowMs / 1000)
        .exec();
      const [incr] = results ?? [];
      if (!incr || incr[0]) throw new Error('rate limit count failed');
      count = Number(incr[1]);
    } catch {
      this.logger.warn({ event: 'rate_limit.unavailable', route });
      // A device mark is a secondary layer (the cookie still works), so with no count it is skipped.
      if (route === 'referral_marks') return false;
      if (route === 'bank_resolve')
        throw new CodedHttpException(503, 'PAYOUT_PROVIDER_UNAVAILABLE');
      return true;
    }
    if (count > limit)
      throw new RateLimitedException(
        Math.max(1, Math.ceil((windowMs - (now % windowMs)) / 1000)),
      );
    return true;
  }
}

export const RateLimit = (route: RateLimitedRoute) =>
  applyDecorators(
    SetMetadata(RATE_LIMIT_ROUTE, route),
    UseGuards(RateLimitGuard),
  );
