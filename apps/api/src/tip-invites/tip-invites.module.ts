import { Module } from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { TipInviteBrowser } from './tip-invite-browser.service.js';
import { TipInvitesController } from './tip-invites.controller.js';
import { TipInvitesEnabledGuard } from './tip-invites-enabled.guard.js';

/** Invites to get a tip (28 Dec 2026). Sign-in finishes one started before it (AuthController). */
@Module({
  controllers: [TipInvitesController],
  providers: [
    TipInviteBrowser,
    TipInvitesEnabledGuard,
    CsrfGuard,
    RateLimitGuard,
  ],
})
export class TipInvitesModule {}
