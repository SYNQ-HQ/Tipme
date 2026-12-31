import { Inject, Injectable } from '@nestjs/common';
import type {
  MyDashboardPreview,
  MyDashboardTrial,
  MyTrialApp,
  TrialAnswerRequest,
  TrialCard,
} from '@tipme/contracts';
import {
  dashboardTrialFor,
  markTrialCardShown,
  saveTrialAnswer,
  setDashboardTrialChoice,
  skipTrialCard,
  trialAppAsks,
  trialCardFor,
} from '@tipme/database';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import {
  dashboardTrialKey,
  readDashboardPreviewTicket,
  signDashboardPreviewTicket,
} from './dashboard-preview-ticket.js';

/**
 * The side-by-side trial of the redesigned dashboard (25 Dec 2026), for the person themselves. Only
 * the dashboard_redesign switch ends the choice; dashboard_poster has no say in it.
 */
@Injectable()
export class DashboardTrial {
  private readonly key: Buffer;

  constructor(
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
  ) {
    this.key = dashboardTrialKey(config.AUTH_CODE_SECRET);
  }

  /** The choice of someone in the `new` group while the switch is off; null for everyone else. */
  async mine(userId: string): Promise<MyDashboardTrial | null> {
    const [everyone, mine] = await Promise.all([
      this.switches.on('dashboard_redesign'),
      dashboardTrialFor(this.database.db, userId),
    ]);
    if (everyone || mine.group !== 'new' || !mine.entryId) return null;
    return {
      useNew: mine.useNew,
      // A fresh one on every read: each dashboard visit renews the 30 days.
      ticket: mine.useNew
        ? signDashboardPreviewTicket(this.key, {
            entryId: mine.entryId,
            userId,
            issuedAt: Date.now(),
          })
        : null,
    };
  }

  /**
   * What the trial adds to a dashboard load's answer: the choice, and the question card due. Nothing at
   * all (absent, not false) for anyone outside it, or once the switch is on for everyone.
   */
  async view(
    userId: string,
  ): Promise<Pick<MyDashboardPreview, 'trial' | 'feedback'>> {
    if (await this.switches.on('dashboard_redesign')) return {};
    const [trial, feedback] = await Promise.all([
      this.mine(userId),
      trialCardFor(this.database.db, { userId }),
    ]);
    return { ...(trial ? { trial } : {}), ...(feedback ? { feedback } : {}) };
  }

  /** Whether the phone app asks its three questions now: as the website's card, over once the switch is on. */
  async app(userId: string): Promise<MyTrialApp> {
    if (await this.switches.on('dashboard_redesign')) return { ask: false };
    return { ask: await trialAppAsks(this.database.db, { userId }) };
  }

  /** Keeps what they said. False when the card isn't theirs. */
  answer(userId: string, answer: TrialAnswerRequest): Promise<boolean> {
    return saveTrialAnswer(this.database.db, { userId, answer });
  }

  /** The card is on their Home, so staff can tell "not asked" from "not answered". False when it isn't theirs. */
  shown(userId: string, card: TrialCard): Promise<boolean> {
    return markTrialCardShown(this.database.db, { userId, card });
  }

  /** Puts a card away for good, unanswered. False when it isn't theirs. */
  notNow(userId: string, card: TrialCard): Promise<boolean> {
    return skipTrialCard(this.database.db, { userId, card });
  }

  /** Saves the choice and answers it as it is now; null when it isn't theirs to make. */
  async choose(
    userId: string,
    useNew: boolean,
  ): Promise<MyDashboardTrial | null> {
    if (await this.switches.on('dashboard_redesign')) return null;
    const saved = await setDashboardTrialChoice(this.database.db, {
      userId,
      useNew,
    });
    return saved ? this.mine(userId) : null;
  }

  /**
   * Whether a ticket's person is in the `new` group now, under the entry it was issued for, and uses
   * the new dashboard. A missing, altered or expired ticket is false before any database read.
   */
  async ticketOn(ticket: string | undefined): Promise<boolean> {
    const facts = readDashboardPreviewTicket(this.key, ticket, Date.now());
    if (!facts) return false;
    const mine = await dashboardTrialFor(this.database.db, facts.userId);
    return mine.useNew && mine.entryId === facts.entryId;
  }
}
